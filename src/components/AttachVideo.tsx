import { Paperclip } from 'lucide-react';
import { useRef } from 'react';

/** Re-link the original clip to a session loaded from JSON (JSON files never contain video). */
export function AttachVideoButton({ onFile, className = 'btn' }: { onFile: (f: File) => void; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={className} onClick={() => ref.current?.click()} title="Re-link the original video file to this analysis"><Paperclip size={15} />Attach video</button>
      <input ref={ref} type="file" accept="video/*" hidden data-testid="attach-video-input" aria-label="Attach original video"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
    </>
  );
}
