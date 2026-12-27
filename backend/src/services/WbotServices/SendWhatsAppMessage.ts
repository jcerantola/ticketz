import { generateWAMessageFromContent, WAMessage } from "libzapitu-rf";
import * as Sentry from "@sentry/node";
import AppError from "../../errors/AppError";
import GetTicketWbot from "../../helpers/GetTicketWbot";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";

import formatBody from "../../helpers/Mustache";
import { verifyMediaMessage, verifyMessage } from "./wbotMessageListener";
import User from "../../models/User";
import { getJidOf } from "./getJidOf";
import Whatsapp from "../../models/Whatsapp";
import { _t } from "../TranslationServices/i18nService";

interface Request {
  body: string;
  ticket: Ticket;
  userId?: number;
  quotedMsg?: Message;
  pix?: boolean;
}

const SendWhatsAppMessage = async ({
  body,
  ticket,
  userId,
  quotedMsg,
  pix = false
}: Request): Promise<WAMessage> => {
  let options = {};

  const connection = await Whatsapp.findByPk(ticket.whatsappId);

  if (!connection) {
    throw new AppError("ERR_WAPP_NOT_FOUND");
  }

  if (connection.status !== "CONNECTED") {
    throw new AppError("ERR_WAPP_NOT_INITIALIZED");
  }

  const wbot = await GetTicketWbot(ticket);

  if (quotedMsg) {
    const chatMessage = await Message.findOne({
      where: {
        id: quotedMsg.id
      }
    });

    if (chatMessage) {
      const msgFound = JSON.parse(chatMessage.dataJson);

      options = {
        quoted: {
          key: msgFound?.key || chatMessage.id,
          message: msgFound?.message
        }
      };
    }
  }

  try {
    if (pix) {
      const jid = getJidOf(ticket);
      const sentMessage = generateWAMessageFromContent(
        jid,
        {
          interactiveMessage: {
            body: { text: "PIX" },
            nativeFlowMessage: {
              messageVersion: 1,
              buttons: [
                {
                  name: "cta_copy",
                  buttonParamsJson: JSON.stringify({
                    display_text: _t("Copiar código PIX", ticket),
                    copy_code: body
                  })
                }
              ]
            }
          }
        },
        { userJid: wbot.user.id }
      );

      await wbot.relayMessage(jid, sentMessage.message, {
        messageId: sentMessage.key.id
      });
      wbot.cacheMessage(sentMessage);
      await verifyMessage(sentMessage, ticket, ticket.contact, { userId });
      return sentMessage;
    }

    const user = userId && (await User.findByPk(userId));
    const formattedBody = formatBody(body, ticket, user);
    const sentMessage = await wbot.sendMessage(
      getJidOf(ticket),
      {
        text: formattedBody
      },
      {
        ...options
      }
    );

    wbot.cacheMessage(sentMessage);

    if (sentMessage?.message?.extendedTextMessage?.thumbnailDirectPath) {
      await verifyMediaMessage(sentMessage, ticket, ticket.contact, { wbot });
    } else {
      await verifyMessage(sentMessage, ticket, ticket.contact);
    }
    return sentMessage;
  } catch (err) {
    Sentry.captureException(err);
    console.log(err);
    throw new AppError("ERR_SENDING_WAPP_MSG");
  }
};

export default SendWhatsAppMessage;
