import { createHmac } from 'node:crypto';
import express from 'express';

const app = express();
app.use(express.json());

app.post('/webhooks/stripe', async (req, res) => {
  const event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], secret);
  await emailQueue.add('receipt', { to: event.data.object.customer_email });
  res.json({ received: true });
});

app.post('/webhooks/github', (req, res) => {
  res.sendStatus(200);
});

app.post('/webhooks/shopify', (req, res) => {
  const digest = createHmac('sha256', secret).update(req.body).digest('base64');
  if (digest !== req.get('x-shopify-hmac-sha256')) return res.sendStatus(401);
  res.sendStatus(200);
});
