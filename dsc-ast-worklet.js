/* Kewe AST capture worklet: 10ms mono Float32 frames, no third-party code. */
class KeweAstCaptureProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.size = Math.max(128, Math.round(sampleRate * 0.01));
        this.pending = new Float32Array(this.size);
        this.offset = 0;
        this.alive = true;
        this.port.onmessage = (ev) => {
            if (ev.data === 'stop') this.alive = false;
        };
    }

    process(inputs, outputs) {
        if (!this.alive) return false;
        var input = inputs[0];
        if (!input || !input.length || !input[0] || !input[0].length) return true;
        var src = input[0];
        var at = 0;
        while (at < src.length) {
            var n = Math.min(this.size - this.offset, src.length - at);
            this.pending.set(src.subarray(at, at + n), this.offset);
            this.offset += n;
            at += n;
            if (this.offset === this.size) {
                // Transfer the buffer instead of cloning it on every 10ms frame.
                var frame = this.pending;
                this.port.postMessage(frame, [frame.buffer]);
                this.pending = new Float32Array(this.size);
                this.offset = 0;
            }
        }
        // Keep the output silent. The node is connected through a zero-gain sink
        // only to keep the audio graph pulling; microphone audio is never played.
        if (outputs[0] && outputs[0][0]) outputs[0][0].fill(0);
        return true;
    }
}

registerProcessor('kewe-ast-capture', KeweAstCaptureProcessor);
