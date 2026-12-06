// Photos in quick capture and in records: picked from the camera or the photo
// library, shrunk in the web view and saved into the record's asset folder.
import { Camera, X } from "lucide-react";
import { api } from "../lib/api";
import { blobToBase64, compress } from "../lib/images";

export interface Shot {
  id: string;
  file: File;
  /** Object URL for the thumbnail. */
  url: string;
}

export const newShot = (file: File): Shot => ({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, file, url: URL.createObjectURL(file) });

/** Save a photo into an asset folder ("ideas/assets", "expenses/<id>/assets"…); returns "assets/<file>". */
export async function savePhoto(dir: string, file: Blob, name = "photo.jpg"): Promise<string> {
  const c = await compress(file, name || "photo.jpg");
  return api.assetWrite(dir, c.name, await blobToBase64(c.blob));
}

/** Thumbnails of the photos taken so far, and a tile that takes or picks more. */
export function PhotoStrip({ shots, onChange, label }: { shots: Shot[]; onChange: (s: Shot[]) => void; label: string }) {
  return (
    <div className="k-photos">
      {shots.map((s) => (
        <div key={s.id} className="k-photo">
          <img src={s.url} alt="" />
          <button
            className="k-photo-x"
            aria-label="×"
            onClick={() => {
              URL.revokeObjectURL(s.url);
              onChange(shots.filter((x) => x.id !== s.id));
            }}
          >
            <X size={13} strokeWidth={3} />
          </button>
        </div>
      ))}
      <label className="k-photo-add">
        <Camera size={20} />
        <span>{label}</span>
        <input
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            if (files.length) onChange([...shots, ...files.map(newShot)]);
          }}
        />
      </label>
    </div>
  );
}
