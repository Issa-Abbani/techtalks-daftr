"use client";

import { useEffect, useState } from "react";

import {
  SettingsList,
  type SettingsLink,
} from "@/components/settings/settings-list";
import { isPlatformAdmin } from "@/lib/admin-api";
import { USE_SAMPLE_DATA } from "@/lib/data-source";

/** The God dashboard's row in Settings, shown only to platform admins (GET /api/admin/me says 200). */
export function AdminSettingsLink({ link }: { link: SettingsLink }) {
  const [show, setShow] = useState(USE_SAMPLE_DATA);
  useEffect(() => {
    if (USE_SAMPLE_DATA) return;
    let stale = false;
    isPlatformAdmin()
      .then((yes) => {
        if (!stale) setShow(yes);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, []);
  return show ? <SettingsList links={[link]} /> : null;
}
