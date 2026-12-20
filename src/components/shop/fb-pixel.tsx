"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Script from "next/script";
import { fbTrack } from "@/lib/fb";

/** Loads the Facebook Pixel and records a page view on every page change. */
export function FbPixel({ pixelId }: { pixelId: string }) {
  const path = usePathname();
  const search = useSearchParams();
  const first = useRef(true);

  useEffect(() => {
    // The first page view is sent by the init snippet below.
    if (first.current) {
      first.current = false;
      return;
    }
    fbTrack("PageView");
  }, [path, search]);

  if (!/^\d{5,20}$/.test(pixelId)) return null;
  return (
    <Script id="fb-pixel" strategy="afterInteractive">
      {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixelId}');fbq('track','PageView');`}
    </Script>
  );
}
