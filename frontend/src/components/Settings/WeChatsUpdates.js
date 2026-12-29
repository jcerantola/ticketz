import React, { useCallback, useEffect, useState } from "react";
import { Box, Button, Typography } from "@material-ui/core";
import api from "../../services/api";
import { i18n } from "../../translate/i18n";

const WeChatsUpdates = ({ installedVersion }) => {
  const [status, setStatus] = useState(null);
  const [checking, setChecking] = useState(true);
  const [failed, setFailed] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    setFailed(false);
    try {
      const { data } = await api.get("/wechats/updates");
      setStatus(data);
    } catch {
      setStatus(null);
      setFailed(true);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  return (
    <Box p={2}>
      <Typography variant="h6" component="h2" gutterBottom>
        {i18n.t("settings.wechatsUpdates.title")}
      </Typography>
      <Typography>
        {i18n.t("settings.wechatsUpdates.installed", {
          version: status?.installedVersion || installedVersion
        })}
      </Typography>
      <Box mt={1} aria-live="polite">
        {checking && (
          <Typography>{i18n.t("settings.wechatsUpdates.checking")}</Typography>
        )}
        {failed && (
          <Typography color="error">
            {i18n.t("settings.wechatsUpdates.failed")}
          </Typography>
        )}
        {status && !checking && (
          <Typography>
            {i18n.t(
              status.updateAvailable
                ? "settings.wechatsUpdates.available"
                : status.latestVersion
                  ? "settings.wechatsUpdates.current"
                  : "settings.wechatsUpdates.noRelease",
              { version: status.latestVersion }
            )}
          </Typography>
        )}
      </Box>
      <Box mt={2}>
        <Button
          variant="contained"
          color="primary"
          onClick={check}
          disabled={checking}
        >
          {i18n.t("settings.wechatsUpdates.check")}
        </Button>
        {status?.releaseUrl && (
          <Button
            href={status.releaseUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {i18n.t("settings.wechatsUpdates.notes")}
          </Button>
        )}
      </Box>
    </Box>
  );
};

export default WeChatsUpdates;
