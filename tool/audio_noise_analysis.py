#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""通话链路杂音客观测量（离线近似）。

同一段信号分别注入
  A 修复前：baseGain 12x + 每 20ms 块 3ms 淡出/6ms 淡入 + 压缩器(-1.2dB, 12:1)
  B 修复后：baseGain 2x + 块间不淡出 + 温和限峰(-3dB, 8:1) + 30Hz 高通
输出 peak / RMS / 削波率 / DC / 50Hz 包络调制 / THD 与 before.wav after.wav。
"""
import os
import wave

import numpy as np

SR = 24000
FRAME = 480


def write_wav(path, x, sr=SR):
    x = np.clip(x, -1.0, 1.0)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((x * 32767).astype('<i2').tobytes())


def synth_speech(seconds=6.0, seed=7):
    rng = np.random.default_rng(seed)
    n = int(SR * seconds)
    t = np.arange(n) / SR
    f0 = 165 + 18 * np.sin(2 * np.pi * 0.7 * t)
    phase = 2 * np.pi * np.cumsum(f0) / SR
    voiced = np.zeros(n)
    for k, amp in enumerate([1.0, 0.55, 0.34, 0.22, 0.15, 0.1, 0.07], start=1):
        voiced += amp * np.sin(k * phase)
    voiced /= 2.5

    env = np.zeros(n)
    pos = 0
    while pos < n:
        seg = int(SR * 0.36)
        e = np.ones(min(seg, n - pos))
        e = e * np.minimum(1, np.linspace(0, 3, len(e)))
        e = e * np.minimum(1, np.linspace(3, 0, len(e)) + 0.35)
        env[pos:pos + len(e)] = np.maximum(env[pos:pos + len(e)], e)
        pos += int(SR * (0.42 + rng.uniform(0, 0.25)))
        if rng.random() < 0.35:
            pos += int(SR * 0.55)
    env = np.clip(env, 0, 1)
    sig = voiced * env

    noise = rng.normal(0, 1, n)
    prev_x = 0.0
    prev_y = 0.0
    hp = np.zeros(n)
    for i in range(n):
        prev_y = 0.86 * (prev_y + noise[i] - prev_x)
        prev_x = noise[i]
        hp[i] = prev_y
    sig += hp * (rng.random(n) < 0.02) * env * 0.18

    sig = sig * (0.30 / max(1e-9, float(np.max(np.abs(sig)))))
    sig = sig + rng.normal(0, 1, n) * (1 / 32768.0)
    return sig


def agc_like(x, base_gain, max_boost=3.0, target_peak=0.95, block=FRAME):
    out = np.copy(x)
    peak_env = 0.0
    gain = 1.0
    for i in range(0, len(x), block):
        seg = out[i:i + block]
        if not len(seg):
            break
        pk = float(np.max(np.abs(seg)))
        rms = float(np.sqrt(np.mean(seg ** 2)))
        if rms < 0.0025 or pk < 0.006:
            continue
        peak_env = pk if peak_env == 0 else max(pk, peak_env * 0.995 + pk * 0.005)
        post = peak_env * base_gain
        target = 1.0
        if 0 < post < target_peak:
            target = min(max_boost, target_peak / post)
        gain += (target - gain) * (0.45 if target > gain else 0.12)
        out[i:i + block] = seg * gain
    return out


def compressor(x, sr, threshold_db, knee_db, ratio, attack, release):
    th = threshold_db
    knee = max(1e-6, knee_db)
    att = np.exp(-1.0 / (sr * attack))
    rel = np.exp(-1.0 / (sr * release))
    env = 0.0
    out = np.zeros_like(x)
    for i, s in enumerate(x):
        a = abs(s)
        if a > env:
            env = att * env + (1 - att) * a
        else:
            env = rel * env + (1 - rel) * a
        lv = 20 * np.log10(max(env, 1e-9))
        if lv <= th - knee / 2:
            red = 0.0
        elif lv >= th + knee / 2:
            red = (th - lv) * (1 - 1 / ratio)
        else:
            xx = lv - (th - knee / 2)
            red = (1 / ratio - 1) * xx * xx / (2 * knee)
        out[i] = s * (10 ** (red / 20))
    return out


def block_fades(x, frame=FRAME, fade_in_ms=6, fade_out_ms=3, sr=SR):
    out = np.zeros_like(x)
    last_tail = None
    fin = int(sr * fade_in_ms / 1000)
    fout = int(sr * fade_out_ms / 1000)
    for i in range(0, len(x), frame):
        seg = x[i:i + frame].copy()
        if not len(seg):
            break
        jump = last_tail is None or abs(seg[0] - last_tail) > 0.012
        if jump and len(seg) > 16:
            k = min(fin, len(seg) >> 1)
            seg[:k] = seg[:k] * (np.arange(k) / k)
        if len(seg) > 16:
            k = min(fout, len(seg) >> 1)
            seg[len(seg) - k:] = seg[len(seg) - k:] * (np.arange(k)[::-1] / k)
        last_tail = seg[-1]
        out[i:i + len(seg)] = seg
    return out


def dc_block(x, sr=SR, fc=30.0):
    R = 1 - 2 * np.pi * fc / sr
    y = np.zeros_like(x)
    xp = 0.0
    yp = 0.0
    for i, s in enumerate(x):
        yp = s - xp + R * yp
        xp = s
        y[i] = yp
    return y


def metrics(x, name):
    peak = float(np.max(np.abs(x)))
    rms = float(np.sqrt(np.mean(x ** 2)))
    clip = float(np.mean(np.abs(x) >= 0.999)) * 100
    dc = float(np.mean(x))
    gate = float(np.mean(np.abs(x) < 0.05 * max(peak, 1e-9))) * 100
    return (name, 20 * np.log10(max(peak, 1e-9)), 20 * np.log10(max(rms, 1e-9)), clip, dc, gate)


def sidebands(x, f=440.0, sr=SR):
    spec = np.abs(np.fft.rfft(x * np.hanning(len(x))))
    freqs = np.fft.rfftfreq(len(x), 1 / sr)

    def at(hz):
        idx = int(np.argmin(np.abs(freqs - hz)))
        return float(spec[max(0, idx - 3):idx + 4].max())

    car = at(f)
    sb = float(np.sqrt(sum(at(f + k * 50) ** 2 + at(f - k * 50) ** 2 for k in (1, 2, 3))))
    return 20 * np.log10((sb + 1e-12) / (car + 1e-12))


def thd(x, f=440.0, sr=SR):
    spec = np.abs(np.fft.rfft(x * np.hanning(len(x))))
    freqs = np.fft.rfftfreq(len(x), 1 / sr)

    def at(hz):
        idx = int(np.argmin(np.abs(freqs - hz)))
        return float(spec[max(0, idx - 3):idx + 4].max())

    fund = at(f)
    harm = float(np.sqrt(sum(at(f * k) ** 2 for k in range(2, 11))))
    return 20 * np.log10((harm + 1e-12) / (fund + 1e-12))


def main():
    outdir = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
    os.makedirs(outdir, exist_ok=True)
    src = synth_speech()
    write_wav(os.path.join(outdir, 'source.wav'), src)

    a = block_fades(compressor(agc_like(src, 12.0) * 12.0, SR, -1.2, 0.0, 12.0, 0.002, 0.12))
    write_wav(os.path.join(outdir, 'before.wav'), a)

    b = compressor(dc_block(agc_like(src, 2.0, 2.5, 0.55) * 2.0), SR, -3.0, 4.0, 8.0, 0.005, 0.12)
    write_wav(os.path.join(outdir, 'after.wav'), b)

    t = np.arange(int(SR * 3)) / SR
    sine = 0.3 * np.sin(2 * np.pi * 440 * t)
    sa = np.clip(block_fades(compressor(agc_like(sine, 12.0) * 12.0, SR, -1.2, 0.0, 12.0, 0.002, 0.12)), -1, 1)
    sb = np.clip(compressor(dc_block(agc_like(sine, 2.0, 2.5, 0.55) * 2.0), SR, -3.0, 4.0, 8.0, 0.005, 0.12), -1, 1)

    print('%-8s %10s %10s %9s %9s %11s' % ('信号', '峰值dBFS', 'RMSdBFS', '削波%', 'DC', '静音门%'))
    for r in (metrics(src, '原始'), metrics(a, '修复前'), metrics(b, '修复后')):
        print('%-8s %10.2f %10.2f %9.3f %9.5f %11.2f' % r)
    print('THD(440Hz@0.3)   修复前 %.2f dB / 修复后 %.2f dB' % (thd(sa), thd(sb)))
    print('50Hz 边带(调制)  修复前 %.2f dB / 修复后 %.2f dB' % (sidebands(sa), sidebands(sb)))
    print('输出:', outdir)


if __name__ == '__main__':
    main()
