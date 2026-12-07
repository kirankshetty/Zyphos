import nodemailer from "nodemailer";

// EMAIL_DELIVERY=off (dev servers, local .env): emails are logged, never sent.
// The dev database is a copy of production, including its email settings and real
// recipients, so dev must not be able to send. Unset = send normally (production).
export const emailDeliveryEnabled = process.env.EMAIL_DELIVERY !== "off";

export function createMailTransport(options: any): nodemailer.Transporter {
  if (emailDeliveryEnabled) return nodemailer.createTransport(options);

  const noSend = nodemailer.createTransport({ jsonTransport: true });
  return {
    sendMail: async (mail: nodemailer.SendMailOptions) => {
      const to = [mail.to, mail.cc, mail.bcc].flat().filter(Boolean).length;
      console.log(`[email] EMAIL_DELIVERY=off: not sent (${to} recipient field(s)), subject="${mail.subject ?? ""}"`);
      return noSend.sendMail(mail);
    },
    verify: async () => true,
    close: () => {},
  } as unknown as nodemailer.Transporter;
}
