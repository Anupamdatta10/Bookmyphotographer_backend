import nodemailer from 'nodemailer';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Imap = require('imap');
import { simpleParser } from 'mailparser';

// Email configuration (read at call time so NestJS ConfigModule has loaded .env)
const getSenderEmail = () => process.env.EMAIL || 'Your Titan email address';
const getSenderPassword = () => process.env.EMAIL_PASSWORD || 'Your Titan password';

// Defaults match the Gmail configuration documented in the backend .env.example.
// Set these variables when using a different mail provider.
const getSmtpHost = () => process.env.SMTP_HOST || 'smtp.gmail.com';
const getSmtpPort = () => Number(process.env.SMTP_PORT || 465);
const getImapHost = () => process.env.IMAP_HOST || 'imap.gmail.com';
const getImapPort = () => Number(process.env.IMAP_PORT || 993);
const getSentFolder = () => process.env.IMAP_SENT_FOLDER || '[Gmail]/Sent Mail';

export async function sendEmailAndAppend(to: string, subject: string, text: string, html?: string) {
  try {
    // Create a nodemailer transporter using SMTP
    const smtpPort = getSmtpPort();
    const transporter = nodemailer.createTransport({
      host: getSmtpHost(),
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: getSenderEmail(),
        pass: getSenderPassword(),
      },
    });

    // Create the email options
    const mailOptions = {
      from: getSenderEmail(),
      to: to,
      subject: subject,
      text: text,
      ...(html ? { html } : {}),
    };

    // Send the email
    const info = await transporter.sendMail(mailOptions);
    // console.log('Email sent successfully.');
    // console.log('Info object:', info);

    // Append the sent email to the "Sent" folder using IMAP
    const imap = new Imap({
      user: getSenderEmail() || '',
      password: getSenderPassword() || '',
      host: getImapHost(),
      port: getImapPort(),
      tls: true,
    });

    imap.once('ready', () => {
      imap.openBox(getSentFolder(), true, (err: any) => {
        if (err) {
          console.error('Error opening "Sent" folder:', err);
          imap.end();
          return;
        }

        // Create the email message as MIMEText
        const emailMessage = `From: ${getSenderEmail()}\r\nTo: ${to}\r\nSubject: ${subject}\r\n\r\n${text}`;

        // Append the sent email to the "Sent" folder
        imap.append(emailMessage, { mailbox: getSentFolder() }, (appendErr: any) => {
          if (appendErr) {
            console.error('Error appending email to "Sent" folder:', appendErr);
          } else {
            console.log('Email appended to "Sent" folder.');
          }
          imap.end();
        });
      });
    });

    imap.once('error', (imapErr: any) => {
      console.error('IMAP Error:', imapErr);
    });

    imap.connect();
  } catch (error) {
    console.error('Error sending email:', error);
    throw error;
  }
}
