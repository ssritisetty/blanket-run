import { useEffect, useState } from 'react';
import { getUrl } from 'aws-amplify/storage';

export function ProofPhotoThumbnail({ photoKey }: { photoKey: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getUrl({ path: photoKey })
      .then((res) => {
        if (active) setUrl(res.url.toString());
      })
      .catch(() => {
        if (active) setUrl(null);
      });
    return () => {
      active = false;
    };
  }, [photoKey]);

  if (!url) {
    return <span className="muted">Proof stored</span>;
  }

  return (
    <a href={url} target="_blank" rel="noreferrer" title="View S3 proof of delivery photo">
      <img src={url} alt="Proof of delivery" className="proof-thumb" />
    </a>
  );
}
