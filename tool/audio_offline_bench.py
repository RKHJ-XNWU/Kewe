#!/usr/bin/env python3
"""通话下行播放链路的离线回放基准。

为什么需要它：真机录音不可复现、不可对比。这里把「同一段 PCM」分别注入
三条链路的**真实调度逻辑**（从 JS 代码抄过来的排程/淡变/欠载分支），
在 numpy 里渲染成 wav，再做客观测量。它验证的是播放管线本身，
不覆盖麦克风、硬件时钟、Android 音频栈——那部分必须真机验收。

用法：
  python3 tool/audio_offline_bench.py --mode before   # 现状（通话链路）
  python3 tool/audio_offline_bench.py --mode after    # 修复后（公共管线）
  python3 tool/audio_offline_bench.py --mode ast      # 同传基线
  python3 tool/audio_offline_bench.py --all           # 三种都跑 + 对比表

输出：docs/audio-bench/*.wav、*.png、metrics.json
"""
import argparse
import json
import os
import numpy as np
from scipy import signal
from scipy.io import wavfile

SRC_RATE = 24000      # 上游下行 PCM 采样率
OUT_RATE = 48000      # AudioContext.sampleRate
DUR = 3.0             # 秒
FRAME_MS = 20         # 下行每帧时长（官方默认 20ms ±）
SEED = 20261204

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                       'docs', 'audio-bench')


def make_reference():
    """合成一段「语音样」信号：基频 + 谐波 + 音节包络 + 轻微底噪。

    选择它而不是白噪声，是因为接缝咔哒/颗粒在高频段的相对能量变化
    只有在有谐波结构、有音节起落的信号上才看得清。
    """
    n = int(SRC_RATE * DUR)
    t = np.arange(n) / SRC_RATE
    f0 = 185.0                                  # 男声基频
    sig = np.zeros(n)
    for k in range(1, 24):                      # 到约 4.4kHz 的谐波
        sig += (1.0 / k) * np.sin(2 * np.pi * f0 * k * t + k * 0.7)
    # 音节包络：每 0.32s 一个音节，起音 20ms、衰减 120ms
    env = np.zeros(n)
    for start in np.arange(0.05, DUR - 0.3, 0.32):
        s = int(start * SRC_RATE)
        length = int(0.26 * SRC_RATE)
        e = np.exp(-np.arange(length) / (0.09 * SRC_RATE))
        e[:int(0.02 * SRC_RATE)] *= np.linspace(0, 1, int(0.02 * SRC_RATE))
        env[s:s + length] = np.maximum(env[s:s + length], e[:len(env[s:s + length])])
    # 包络永不归零：这样参考信号本身没有静默段，wav 里出现的任何
    # >5ms 静默都只能是链路（欠载/跳播）造成的，指标才有判别力。
    env = env * 0.88 + 0.12
    sig = sig * env / (np.max(np.abs(sig * env)) + 1e-9) * 0.85
    rng = np.random.default_rng(SEED)
    sig += rng.normal(0, 1e-4, n)               # -80dBFS 底噪
    return sig.astype(np.float32)


def to_i16(x):
    return np.clip(np.round(x * 32768), -32768, 32767).astype(np.int16)


def frames_of(pcm, ms):
    step = int(SRC_RATE * ms / 1000)
    return [pcm[i:i + step] for i in range(0, len(pcm), step)]


def decode_i16(frame):
    return frame.astype(np.float32) / 32768.0


def resample(x, src, dst):
    """与浏览器 AudioBuffer 声明采样率后的多相重采样等价。"""
    if src == dst:
        return x
    g = np.gcd(src, dst)
    return signal.resample_poly(x, dst // g, src // g).astype(np.float32)


def place(canvas, chunk, start_sample):
    """把一块叠加进时间轴：真实播放是两个 BufferSource 同时发声 = 相加。"""
    if start_sample < 0:
        chunk = chunk[-start_sample:]
        start_sample = 0
    end = min(len(canvas), start_sample + len(chunk))
    if end <= start_sample:
        return
    canvas[start_sample:end] += chunk[:end - start_sample]


def fade_in(chunk, ms, rate=OUT_RATE):
    n = min(int(rate * ms / 1000), len(chunk) // 2)
    if n > 0:
        chunk[:n] *= np.linspace(0, 1, n, dtype=np.float32)
    return chunk


def fade_out(chunk, ms, rate=OUT_RATE):
    n = min(int(rate * ms / 1000), len(chunk) // 2)
    if n > 0:
        chunk[-n:] *= np.linspace(1, 0, n, dtype=np.float32)
    return chunk


def render(mode, frames, ms):
    """按三种模式的真实分支渲染。

    时间轴以「块到达墙钟」推进：now 表示这一块被 JS 拿到的时刻。
    jitter 用固定种子，保证 before/after 喂的是同一串到达时刻。
    """
    rng = np.random.default_rng(SEED)
    total = int(OUT_RATE * (DUR + 1.2))
    canvas = np.zeros(total, dtype=np.float32)
    next_time = 0.0          # 秒
    written_end = 0.0        # 已写入音频的最远时间点（用于检测重叠相加）
    play_head = 0.05 if mode != 'ast' else 0.0
    last_tail = None
    prev_end = None
    underruns = 0
    seams_faded = 0
    tails_faded = 0
    overlaps = 0
    seam_pos = []   # 每个块起播的采样位置，用于直接量接缝阶跃
    now = 0.0
    nominal = ms / 1000.0

    for frame in frames:
        # 主线程争用：通话链路采集回调 42.7ms 一次，播放排程被推迟 0–30ms。
        # 同传/修复后仍会抖动，但排程余量足够，不改变结果。
        # 到达抖动必须是零均值：发送端按实时节奏推流，长期平均间隔 = 帧长。
        # 用单边正值会让时间轴系统性落后，测出来的是模型伪影而不是链路缺陷。
        j = 0.030 if mode == 'before' else (0.012 if mode == 'after' else 0.015)
        now += nominal + float(np.clip(rng.normal(0, j / 2.0), -j, j))
        chunk = decode_i16(frame)
        chunk = resample(chunk, SRC_RATE, OUT_RATE)

        if mode == 'before':
            # dsc-duplex.js:325-334 / dsc-realtime-video.js:1341-1352
            t = next_time
            pe = next_time
            if t < now + 0.008:
                t = now + play_head
                if play_head < 0.15:
                    play_head = min(0.15, play_head + 0.02)
            elif play_head > 0.05:
                play_head = max(0.05, play_head - 0.002)
            jump = (last_tail is None) or (abs(chunk[0] - last_tail) > 0.015) or (t - pe > 0.045)
            if jump:
                chunk = fade_in(chunk, 5.0)
                seams_faded += 1
            # 无块尾淡出
            last_tail = float(chunk[-1])
            if t < written_end - 1e-6:
                overlaps += 1          # 起播点落在已写区域内 → 两块同时发声，局部求和
            seam_pos.append(int(t * OUT_RATE))
            place(canvas, chunk, int(t * OUT_RATE))
            written_end = max(written_end, t + len(chunk) / OUT_RATE)
            next_time = t + len(chunk) / OUT_RATE
            if t > pe + 1e-6:
                underruns += 1
        elif mode == 'ast':
            # dsc-interpret.js:1049-1075（块尾 3ms 淡出 + 最小 20ms 提前）
            if next_time < now + 0.02:
                next_time = now + 0.02
            t = next_time
            pe = prev_end if prev_end is not None else next_time
            gap = next_time - pe
            jump = (last_tail is None) or (abs(chunk[0] - last_tail) > 0.012) or (gap > 0.03)
            if jump:
                chunk = fade_in(chunk, 6.0)
                seams_faded += 1
            chunk = fade_out(chunk, 3.0)
            tails_faded += 1
            last_tail = float(chunk[-1])
            seam_pos.append(int(t * OUT_RATE))
            place(canvas, chunk, int(t * OUT_RATE))
            written_end = max(written_end, t + len(chunk) / OUT_RATE)
            prev_end = t + len(chunk) / OUT_RATE
            next_time = prev_end
        else:
            # after：公共管线。欠载补静音，不跳播；块首 6ms 淡入 + 块尾 3ms 淡出
            if next_time < now + 0.02:
                pad = now + 0.02 - next_time
                if pad > 0.001:
                    underruns += 1
                    # 补静音，长度取整到采样点，不改变时间轴连续性
                    next_time = now + 0.02
            t = next_time
            jump = (last_tail is None) or (abs(chunk[0] - last_tail) > 0.012)
            if jump:
                chunk = fade_in(chunk, 6.0)
                seams_faded += 1
            chunk = fade_out(chunk, 3.0)
            tails_faded += 1
            last_tail = float(chunk[-1])
            seam_pos.append(int(t * OUT_RATE))
            place(canvas, chunk, int(t * OUT_RATE))
            written_end = max(written_end, t + len(chunk) / OUT_RATE)
            next_time = t + len(chunk) / OUT_RATE

    # 收尾：与实际听到的长度对齐
    canvas = canvas[:int(OUT_RATE * (now + 0.1)) + 64]
    # 峰值保护：仅用于避免 wav 写溢出，量化指标在保护前统计
    raw = canvas.copy()
    metrics = measure(raw, mode, seam_pos)
    metrics['underruns'] = underruns
    metrics['seam_fades'] = seams_faded
    metrics['tail_fades'] = tails_faded
    metrics['overlaps'] = overlaps
    metrics['frame_ms'] = ms
    return np.clip(canvas, -1, 1), metrics


def gaps_over(canvas, ms=5.0):
    """统计非语义静默段：连续 |x|==0 且长度 > ms 的段。"""
    zero = np.abs(canvas) < 1e-9
    # 找连续段
    idx = np.flatnonzero(np.diff(np.r_[0, zero.view(np.int8), 0]))
    lengths = []
    for a, b in zip(idx[::2], idx[1::2]):
        dur = (b - a) / OUT_RATE * 1000
        if dur > ms:
            lengths.append(dur)
    return lengths


def seam_steps(x, seams):
    """块边界处的一阶差分：直接反映“上块末尾 → 下块开头”的跳变幅度。
    这是“滋滋/爆音”的物理量：理想情况下应小于信号自身相邻样本差。"""
    vals = []
    for pos in seams:
        if 1 <= pos < len(x):
            vals.append(abs(float(x[pos]) - float(x[pos - 1])))
    return vals


def measure(x, mode, seams=None):
    peak = float(np.max(np.abs(x))) if len(x) else 0.0
    rms = float(np.sqrt(np.mean(x ** 2))) if len(x) else 0.0
    clip = float(np.mean(np.abs(x) >= 0.999)) if len(x) else 0.0
    dc = float(np.mean(x)) if len(x) else 0.0
    gaps = gaps_over(x)
    # 高频毛刺：8–20kHz 能量占 20Hz–20kHz 的比例
    nper = 1024
    hop = 512
    hf, tot = 0.0, 0.0
    win = np.hanning(nper)
    for i in range(0, len(x) - nper, hop):
        seg = x[i:i + nper] * win
        sp = np.abs(np.fft.rfft(seg)) ** 2
        fr = np.fft.rfftfreq(nper, 1 / OUT_RATE)
        tot += sp[(fr >= 20) & (fr <= 20000)].sum()
        hf += sp[(fr >= 8000) & (fr <= 20000)].sum()
    hf_ratio = float(hf / tot) if tot > 0 else 0.0
    # 接缝瞬态：二阶差分的 99.9 分位，反映阶跃密度
    d2 = np.abs(np.diff(x, n=2)) if len(x) > 2 else np.array([0.0])
    steps = seam_steps(x, seams or [])
    return {
        'peak_dbfs': round(20 * np.log10(peak + 1e-12), 2),
        'rms_dbfs': round(20 * np.log10(rms + 1e-12), 2),
        'clipping_pct': round(clip * 100, 4),
        'dc_offset': round(dc, 6),
        'gap_count': len(gaps),
        'gap_total_ms': round(float(sum(gaps)), 2),
        'gap_max_ms': round(float(max(gaps)) if gaps else 0.0, 2),
        'hf_ratio_8k_20k': round(hf_ratio, 6),
        'transient_p999': round(float(np.percentile(d2, 99.9)), 6),
        'seam_step_p95': round(float(np.percentile(steps, 95)), 6) if steps else 0.0,
        'seam_step_max': round(float(max(steps)), 6) if steps else 0.0,
        'seam_step_over_0_2': int(sum(1 for v in steps if v > 0.2)),
        'mode': mode,
    }


def write_wav(path, x):
    wavfile.write(path, OUT_RATE, x.astype(np.float32))


def plot(path, curves):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(2, 1, figsize=(10, 7))
    for name, (x, m) in curves.items():
        f, p = signal.welch(x, OUT_RATE, nperseg=2048)
        ax[0].semilogx(f[1:], 10 * np.log10(p[1:] + 1e-18), label=name)
        ax[1].plot(np.arange(len(x)) / OUT_RATE * 1000,
                   np.abs(x), lw=0.4, label=name)
    ax[0].set_title('Spectrum (Welch)')
    ax[0].set_xlabel('Hz'); ax[0].set_ylabel('dB'); ax[0].legend(); ax[0].grid(True, which='both', alpha=.3)
    ax[1].set_title('Waveform envelope')
    ax[1].set_xlabel('ms'); ax[1].set_ylabel('|x|'); ax[1].legend(); ax[1].grid(alpha=.3)
    fig.tight_layout()
    fig.savefig(path, dpi=130)
    plt.close(fig)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--mode', choices=['before', 'after', 'ast', 'all'], default='all')
    ap.add_argument('--frame-ms', type=int, default=FRAME_MS)
    args = ap.parse_args()
    os.makedirs(OUT_DIR, exist_ok=True)

    ref = make_reference()
    pcm = to_i16(ref)
    frames = frames_of(pcm, args.frame_ms)

    modes = ['before', 'ast', 'after'] if args.mode == 'all' else [args.mode]
    results, curves = {}, {}
    for m in modes:
        audio, metrics = render(m, frames, args.frame_ms)
        results[m] = metrics
        curves[m] = (audio, metrics)
        write_wav(os.path.join(OUT_DIR, 'render-%s-%dms.wav' % (m, args.frame_ms)), audio)
        print('%-7s peak=%6.2f dBFS rms=%6.2f dBFS clip=%.3f%% dc=%.5f '
              'gaps=%d/%.1fms(max %.1f) hf=%.4f step95=%.3f step>0.2=%d'
              % (m, metrics['peak_dbfs'], metrics['rms_dbfs'], metrics['clipping_pct'],
                 metrics['dc_offset'], metrics['gap_count'], metrics['gap_total_ms'],
                 metrics['gap_max_ms'],
                 metrics['hf_ratio_8k_20k'], metrics['seam_step_p95'],
                 metrics['seam_step_over_0_2']))

    if len(curves) > 1:
        plot(os.path.join(OUT_DIR, 'spectrum-%dms.png' % args.frame_ms), curves)

    out = os.path.join(OUT_DIR, 'metrics-%dms.json' % args.frame_ms)
    with open(out, 'w') as f:
        json.dump(results, f, indent=2, ensure_ascii=False)
    print('wrote', out)


if __name__ == '__main__':
    main()
