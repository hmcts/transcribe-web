"use client";

import { useRouter } from "next/navigation";
import AudioUploader from "@/components/audio/upload/audio-uploader";
import { usePageTitle } from "@/hooks/use-page-title";
import { DECISIONS_HREF } from "@/lib/navigation";

// No redirect yet: the row for `/upload` in lib/routes/redirects.ts points at Add a
// recording (/hearings/add-recording), which does not exist, so it is not applied
// here until that page ships (hearings-11).
export default function UploadPage() {
  usePageTitle("Upload a recording");
  const router = useRouter();

  const handleClose = () => {
    router.push(DECISIONS_HREF);
  };

  return (
    <div className="w-full">
      <AudioUploader onClose={handleClose} />
    </div>
  );
}
