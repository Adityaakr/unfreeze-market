"use client";

import Image from "next/image";
import { useState } from "react";

/** Publisher's own site icon in a 60px circle (docs/design-system.md); initials if it fails. */
export function PublisherLogo({ name, src }: { name: string; src: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="grid size-[60px] shrink-0 place-items-center overflow-hidden rounded-full bg-white text-[13px] font-bold text-ink shadow-tag">
      {failed ? (
        name
          .split(" ")
          .map((w) => w[0])
          .join("")
          .slice(0, 2)
      ) : (
        <Image
          src={src}
          alt={name}
          width={60}
          height={60}
          unoptimized
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      )}
    </span>
  );
}
