// Everything that touches the video file, off the main thread: probe, listen, render.
import "../guard";
import { serve } from "../rpc";
import { findSubject, listen, pickOutputSize, probe, render } from "../media";
import type { EditDecisionList } from "../edl";
import type { DecodedAudio } from "../media";

serve({
  probe: async ({ file }: { file: Blob }) => ({ ...(await probe(file)), output: await pickOutputSize() }),
  listen: async ({ file, start, end }: { file: Blob; start: number; end: number }, { progress, signal, transfer }) => {
    const pcm = await listen(file, start, end, (d, t) => progress("listen", d, t), signal);
    transfer.push(pcm.buffer);
    return pcm;
  },
  subject: async ({ file, end }: { file: Blob; end: number }, { signal }) => findSubject(file, end, signal),
  render: async ({ file, edl, decodedAudio }: { file: Blob; edl: EditDecisionList; decodedAudio?: DecodedAudio }, { progress, signal, transfer }) => {
    const r = await render(file, edl, { onProgress: (d, t) => progress("render", d, t), signal, decodedAudio });
    transfer.push(r.data);
    return r;
  },
});
