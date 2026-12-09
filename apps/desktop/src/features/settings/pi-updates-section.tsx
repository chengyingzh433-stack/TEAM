import { t } from "../../../contracts/i18n";
import { useEffect, useState } from "react";
import type { PiUpdateAction, PiUpdateStatus } from "../../../contracts/pi-update";
import { SettingsGroup, SettingsRow } from "./settings-utils";
import { SettingsSwitch } from "./settings-controls";
export function PiUpdatesSection() {
  const [info, setInfo] = useState<PiUpdateStatus>();
  const [working, setWorking] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const refresh = () => {
      const api = window.piApp;
      if (!api) return;
      api
        .piUpdate("status")
        .then((s) => {
          if (active) setInfo(s);
        })
        .catch((e: unknown) => {
          if (active) setError(String(e));
        });
    };
    refresh();
    const timer = setInterval(refresh, 2500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  function act(action: PiUpdateAction) {
    const api = window.piApp;
    if (!api) return;
    setWorking(true);
    setError("");
    api
      .piUpdate(action)
      .then(setInfo)
      .finally(() => setWorking(false))
      .catch((e: unknown) => setError(String(e)));
  }
  const status = info?.pending
    ? t("settings.piUpdate.pending", { version: info.pending })
    : info?.busy || working
      ? t("settings.piUpdate.busy")
      : info?.latest && !info.available
        ? t("settings.piUpdate.upToDate")
        : info?.latest
          ? t("settings.piUpdate.latest", { version: info.latest })
          : t("settings.piUpdate.source");
  return (
    <SettingsGroup title={t("settings.piUpdate.group")}>
      <SettingsRow
        title={t("settings.piUpdate.version", { version: info?.current ?? "…" })}
        description={error || info?.error || status}
      >
        <button
          type="button"
          className="button button--secondary"
          disabled={!info || working || info.busy}
          onClick={() => act("check")}
        >
          {t("settings.piUpdate.check")}
        </button>
        {info?.available && !info.pending && (
          <button
            type="button"
            className="button"
            disabled={working || info.busy}
            onClick={() => act("install")}
          >
            {t("settings.piUpdate.install")}
          </button>
        )}
      </SettingsRow>
      <SettingsRow
        title={t("settings.piUpdate.auto")}
        description={t("settings.piUpdate.description")}
      >
        <SettingsSwitch
          label={t("settings.piUpdate.auto")}
          disabled={!info || working}
          checked={info?.auto ?? false}
          onChange={(enabled) => act(enabled ? "enable" : "disable")}
        />
      </SettingsRow>
    </SettingsGroup>
  );
}
