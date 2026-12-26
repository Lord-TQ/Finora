import React, { useMemo } from "react";
import qrcode from "qrcode-generator";
import Svg, { Path, Rect } from "react-native-svg";

export function InvitationQr({ url, label = "Friend invitation QR code" }: { url: string; label?: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    const size = qr.getModuleCount();
    const cells: string[] = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (qr.isDark(y, x)) cells.push(`M${x + 4} ${y + 4}h1v1h-1z`);
      }
    }
    return { size: size + 8, path: cells.join("") };
  }, [url]);
  return (
    <Svg width={196} height={196} viewBox={`0 0 ${size} ${size}`} accessibilityLabel={label}>
      <Rect width={size} height={size} fill="#fff" />
      <Path d={path} fill="#111" />
    </Svg>
  );
}
