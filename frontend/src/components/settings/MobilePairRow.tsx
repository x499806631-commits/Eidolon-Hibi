"use client";

import { useState } from "react";

import { MobilePairDialog } from "@/components/app/MobilePairDialog";
import { SettingsRow } from "@/components/settings/SettingsRow";
import { copy } from "@/i18n";
import { MobileCompanionIcon } from "@/theme/icons";

const t = copy.settings.mobile;

/** 设置一级里「手机伴侣」行：点了打开扫码配对与设备管理弹窗。 */
export function MobilePairRow() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <SettingsRow onSelect={() => setOpen(true)} label={t.label} Icon={MobileCompanionIcon} />
      <MobilePairDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
