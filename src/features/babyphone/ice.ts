// The signalling API transports one complete SDP, not trickled ICE updates.
// Listen before setLocalDescription: some browsers deliver candidates even
// when the SDP snapshot returned by localDescription has not caught up yet.
export class IceCandidateError extends Error {
  constructor(message = "Aucune adresse réseau disponible. Vérifie le Wi-Fi et garde Dodo ouvert sur les deux appareils.") {
    super(message);
    this.name = "IceCandidateError";
  }
}

type Candidate = Pick<RTCIceCandidateInit, "candidate" | "sdpMid" | "sdpMLineIndex">;

export function hasIceCandidates(sdp?: string): boolean {
  return /^a=candidate:[^\r\n]+/m.test(sdp || "");
}

export function mergeIceCandidates(sdp: string, candidates: Candidate[]): string {
  const sections = sdp.split(/(?=^m=)/m);
  for (const candidate of candidates) {
    if (!candidate.candidate?.startsWith("candidate:") || /[\r\n]/.test(candidate.candidate)) continue;
    const line = `a=${candidate.candidate}`;
    const lineIndex = candidate.sdpMid != null
      ? sections.findIndex((section, index) => index > 0 && section.split(/\r?\n/).includes(`a=mid:${candidate.sdpMid}`))
      : candidate.sdpMLineIndex != null ? candidate.sdpMLineIndex + 1 : -1;
    if (lineIndex < 1 || lineIndex >= sections.length) continue;
    const section = sections[lineIndex];
    if (section.split(/\r?\n/).includes(line)) continue;
    const eol = section.includes("\r\n") ? "\r\n" : "\n";
    const endMarker = section.indexOf("a=end-of-candidates");
    sections[lineIndex] = endMarker >= 0
      ? section.slice(0, endMarker) + line + eol + section.slice(endMarker)
      : section + (section.endsWith("\n") ? "" : eol) + line + eol;
  }
  return sections.join("");
}

export async function gatherLocalDescription(
  pc: RTCPeerConnection,
  description: RTCSessionDescriptionInit,
  timeoutMs = 16000,
): Promise<RTCSessionDescriptionInit> {
  const candidates: Candidate[] = [];
  let finish: (() => void) | undefined;
  let gatheringEnded = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const collect = (event: RTCPeerConnectionIceEvent) => {
    if (event.candidate?.candidate) {
      const { candidate, sdpMid, sdpMLineIndex } = event.candidate;
      candidates.push({ candidate, sdpMid, sdpMLineIndex });
    } else if (event.candidate === null) {
      gatheringEnded = true;
      finish?.();
    }
  };
  const onState = () => {
    if (gatheringEnded || pc.iceGatheringState === "complete" || pc.connectionState === "closed") finish?.();
  };
  pc.addEventListener("icecandidate", collect);
  pc.addEventListener("icegatheringstatechange", onState);
  pc.addEventListener("connectionstatechange", onState);
  try {
    await pc.setLocalDescription(description);
    await new Promise<void>(resolve => {
      finish = resolve;
      timer = setTimeout(resolve, timeoutMs);
      onState();
    });
    if (pc.connectionState === "closed") throw new IceCandidateError("Tentative de connexion interrompue.");
    const current = pc.localDescription;
    const sdp = mergeIceCandidates(current?.sdp || description.sdp || "", candidates);
    if (!hasIceCandidates(sdp)) throw new IceCandidateError();
    return { type: description.type, sdp };
  } finally {
    clearTimeout(timer);
    pc.removeEventListener("icecandidate", collect);
    pc.removeEventListener("icegatheringstatechange", onState);
    pc.removeEventListener("connectionstatechange", onState);
  }
}
