---
name: contact-form
description: 'Make a contact form that really sends, end to end: validation, sending through an email service, a clear answer to the visitor, and what the person must give. Use when a site has a contact or quote form.'
metadata:
  family: opinion
  description-fr: 'Un formulaire de contact qui envoie vraiment, de bout en bout : vérification, envoi par un service d’e-mail, réponse claire au visiteur. Quand un site a un formulaire de contact ou de devis.'
  author: pono
---

# A contact form that works

A form that shows « temporarily unavailable » is a broken promise on the client's site. Finish it,
or say plainly what is missing.

## On a Pono site template

The starter already has `src/server/contact.ts`: it validates, then sends through Resend when three
variables exist. Keep it; adapt the fields and texts to the brief.

| Variable         | What it is                                 | Example                        |
| ---------------- | ------------------------------------------ | ------------------------------ |
| `RESEND_API_KEY` | the email service key (a secret)           | asked, never written           |
| `CONTACT_TO`     | the address that receives the messages     | the client's address           |
| `CONTACT_FROM`   | the sender, on a domain verified at Resend | `Site <contact@client-domain>` |

1. Call `what_is_missing` with the projectId: it names the email key when it is missing.
2. Ask for each missing one with `request_variable` (name in capitals, and why). The person types
   the value in the console. **Never ask for a value in the chat.**
3. Development values reach the sandbox only. **For production, the person sets the same three at
   the hosting** (Netlify: Site configuration → Environment variables; Vercel: Settings →
   Environment Variables), then the next release uses them. Say it in those words.
4. Test in the preview: send a real message, then check the answer the visitor sees.

## Rules for any form

- Validate on the server, never only in the browser: required fields, a real email shape, a length
  limit on every field.
- The sender address is the site's, the visitor's address goes in `reply_to`: never send « from »
  the visitor.
- One clear answer for each case: sent (with a reply delay only if the client confirmed one),
  invalid (which field), unavailable (another way to reach them that the client gave: phone, email,
  WhatsApp link).
- No message stored in the browser or in logs; nothing sent to a third party without saying so in
  the privacy page (see `client-legal-pages`).
- Accessible: a visible label for each field, errors next to their field and announced, a submit
  button that states its action and shows the sending state.
- Against spam: a hidden honeypot field and a minimum time on the page before sending; a captcha
  only if spam actually arrives.
