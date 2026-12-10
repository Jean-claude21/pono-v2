---
name: emails
description: 'Send transactional emails that arrive: a verified sending domain, a key kept out of the code, plain and HTML versions, no duplicate sends. Use for confirmations, reminders, password resets and receipts.'
metadata:
  family: opinion
  description-fr: 'Envoyer des e-mails transactionnels qui arrivent : domaine d’envoi vérifié, clé hors du code, versions texte et HTML, pas de double envoi. Pour confirmations, rappels, mots de passe et reçus.'
  author: pono
---

# Emails that arrive

## Setup

- One email service for the project (Resend on Pono's templates). Its key is a variable
  (`RESEND_API_KEY`), asked with `request_variable` for development and set at the hosting for
  production. Never in the code, never in the chat.
- Send from an address on the client's **own domain, verified** at the service (SPF and DKIM records
  added at the domain's DNS). Without it, messages land in spam or are refused: tell the person
  which records to add, from the service's own page.
- `reply_to` is the person the recipient should answer (the visitor, for a contact form).

## Each message

- A subject that says what it is (« Votre rendez-vous du 12 mars est confirmé »).
- A plain-text version beside the HTML; the HTML works without images and in dark mode.
- In the recipient's language; the client's name and a real way to reach them at the bottom.
- Links to the live site, never to a preview.

## Sending

- Send from the server only. Record each send (what, to whom, when) so a retry never sends twice.
- Reminders run as a scheduled job, hourly at most, never a loop that polls the database (Pono's
  databases sleep between uses).
- A failed send is retried a few times with a delay, then reported, never silently dropped.

For a contact form, follow `contact-form`.
