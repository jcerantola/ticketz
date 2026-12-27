import React, { useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField
} from "@material-ui/core";
import { i18n } from "../../translate/i18n";

const SendPixButton = ({ disabled, onSend, onError }) => {
  const [code, setCode] = useState(null);
  const [sending, setSending] = useState(false);
  const pixCode = code?.trim() || "";
  const validCode = /^000201[^\r\n]*6304[\da-f]{4}$/i.test(pixCode);

  const handleSend = async event => {
    event.preventDefault();
    if (disabled || sending || !validCode) return;

    setSending(true);
    try {
      await onSend(pixCode);
      setCode(null);
    } catch (err) {
      onError(err);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <Button
        size="small"
        disabled={disabled}
        aria-label={i18n.t("messagesInput.pixTitle")}
        onClick={() => setCode("")}
      >
        PIX
      </Button>
      <Dialog
        open={code !== null}
        onClose={sending ? undefined : () => setCode(null)}
        aria-labelledby="send-pix-title"
        fullWidth
        maxWidth="sm"
      >
        <form onSubmit={handleSend}>
          <DialogTitle id="send-pix-title">
            {i18n.t("messagesInput.pixTitle")}
          </DialogTitle>
          <DialogContent>
            <TextField
              id="send-pix-code"
              autoFocus
              fullWidth
              multiline
              minRows={3}
              disabled={sending}
              label={i18n.t("messagesInput.pixCode")}
              value={code ?? ""}
              onChange={event => setCode(event.target.value)}
              error={Boolean(pixCode) && !validCode}
              helperText={i18n.t(
                pixCode && !validCode
                  ? "messagesInput.pixInvalid"
                  : "messagesInput.pixHelp"
              )}
            />
          </DialogContent>
          <DialogActions>
            <Button disabled={sending} onClick={() => setCode(null)}>
              {i18n.t("messagesInput.pixCancel")}
            </Button>
            <Button
              type="submit"
              color="primary"
              disabled={disabled || sending || !validCode}
            >
              {i18n.t("messagesInput.pixTitle")}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </>
  );
};

export default SendPixButton;
