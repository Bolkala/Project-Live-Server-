import { useState, useEffect } from 'react';
import { FileText, Film, Music, File as FileIcon, Image as ImageIcon } from 'lucide-react';
import { isSafeHttpUrl } from '../lib/supabase';
import {
  getFileCategory,
  getFileExtension,
  isAudioFile,
  isVideoFile,
} from '../lib/utils';

interface FilePreviewProps {
  fileUrl: string;
  fileName: string | null;
  mode?: 'thumbnail' | 'full';
  className?: string;
}

export function FilePreview({
  fileUrl,
  fileName,
  mode = 'thumbnail',
  className = '',
}: FilePreviewProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [fileUrl]);

  const safeUrl = isSafeHttpUrl(fileUrl) ? fileUrl : null;
  const category = getFileCategory(fileName, fileUrl);
  const ext = getFileExtension(fileName || fileUrl).toUpperCase() || 'FILE';
  const displayName = fileName || 'Attached file';

  if (safeUrl && category === 'image' && !imgFailed) {
    return (
      <img
        src={safeUrl}
        alt={displayName}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={
          mode === 'full'
            ? `max-h-[62vh] w-auto max-w-full rounded-lg object-contain mx-auto bg-slate-100 dark:bg-slate-900 ${className}`
            : `w-full h-full object-cover ${className}`
        }
      />
    );
  }

  if (safeUrl && mode === 'full' && isVideoFile(fileName, fileUrl)) {
    return (
      <video
        src={safeUrl}
        controls
        className={`max-h-[60vh] w-full rounded-lg bg-black ${className}`}
      >
        Your browser does not support embedded video playback.
      </video>
    );
  }

  if (safeUrl && mode === 'full' && isAudioFile(fileName, fileUrl)) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-4 p-8 rounded-lg bg-slate-100 dark:bg-slate-800/60 ${className}`}
      >
        <div className="w-12 h-12 rounded-full bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
          <Music className="w-6 h-6" aria-hidden="true" />
        </div>
        <p className="text-sm font-medium text-slate-800 dark:text-slate-100 text-center break-all">
          {displayName}
        </p>
        <audio src={safeUrl} controls className="w-full max-w-md" />
      </div>
    );
  }

  const FallbackIcon =
    category === 'image'
      ? ImageIcon
      : category === 'document'
        ? FileText
        : category === 'media'
          ? isAudioFile(fileName, fileUrl)
            ? Music
            : Film
          : FileIcon;

  return (
    <div
      className={`w-full h-full flex flex-col items-center justify-center gap-2 bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 p-4 ${className}`}
    >
      <FallbackIcon className={mode === 'full' ? 'w-10 h-10' : 'w-6 h-6'} aria-hidden="true" />
      <span className="font-mono text-[11px] font-medium tracking-wider uppercase text-slate-600 dark:text-slate-300">
        {ext}
      </span>
      {mode === 'full' && (
        <p className="text-xs text-slate-500 dark:text-slate-400 text-center max-w-xs break-words">
          Preview is not available inline for this file type. Use Open or Download below.
        </p>
      )}
    </div>
  );
}
