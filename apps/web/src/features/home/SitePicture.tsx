import { useState, type ReactNode } from 'react';
import * as m from '@/paraglide/messages.js';
import { projectHue } from '@/ui/hue';

/** Where Pono relays a project's picture, or one deployment's (093). */
export const pictureSrc = (projectId: string, deployment?: string | null): string =>
  `/v1/projects/${projectId}/picture${deployment ? `?d=${encodeURIComponent(deployment)}` : ''}`;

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
  children,
}: Readonly<{
  projectId: string;
  name: string;
  /** A deployment's own picture instead of the live site's. */
  deployment?: string | null | undefined;
  alt: string;
  /** False when Pono knows there is no picture: no request is made. */
  available?: boolean;
  /** Drawn over the picture, such as the zones a release changes (094). */
  children?: ReactNode;
}>) {
  const [failed, setFailed] = useState(false);
  const src = pictureSrc(projectId, deployment);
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
      {children}
    </div>
  );
}
