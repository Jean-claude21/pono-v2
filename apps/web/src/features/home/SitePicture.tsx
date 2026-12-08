import { useState } from 'react';
import * as m from '@/paraglide/messages.js';
import { projectHue } from '@/ui/hue';

/**
 * A site as an image (093, the contact sheet): the picture the hosting took, read through Pono.
 * Without one (another hosting, a project with no page), the project's initial on its hue keeps
 * the frame's place, so the sheet never has holes.
 */
export function SitePicture({
  projectId,
  name,
  deployment,
  alt,
  available = true,
}: Readonly<{
  projectId: string;
  name: string;
  /** A deployment's own picture instead of the live site's. */
  deployment?: string | null | undefined;
  alt: string;
  /** False when Pono knows there is no picture: no request is made. */
  available?: boolean;
}>) {
  const [failed, setFailed] = useState(false);
  const src = `/v1/projects/${projectId}/picture${deployment ? `?d=${encodeURIComponent(deployment)}` : ''}`;
  if (!available || failed)
    return (
      <div className="shot shot-none" role="img" aria-label={`${alt} · ${m.picture_none()}`}>
        <span className="shot-initial" style={{ background: projectHue(projectId) }}>
          {name.trim().charAt(0).toUpperCase()}
        </span>
      </div>
    );
  return (
    <div className="shot">
      <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} />
    </div>
  );
}
