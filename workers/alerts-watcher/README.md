# Vigilante de alertas en segundo plano

Worker de Cloudflare que revisa cada minuto todas las alertas activas y envía
una notificación push cuando una salta, aunque la app esté cerrada.

- Alertas de precio, RSI y MACD (`user_alerts`) y alertas de líneas
  (`user_drawings.alert`).
- Compara el **máximo y el mínimo** de la vela de 1 minuto recién cerrada con
  el nivel, así que un pico que cruza y vuelve dentro del minuto también
  cuenta. RSI y MACD se calculan en la temporalidad con que se creó la alerta,
  sobre velas cerradas.
- Solo Binance (spot y perpetuos) y Bybit. Acciones, índices y macro no se
  vigilan en segundo plano.
- Granularidad: un minuto, no cada tick.
- Sin aviso doble: si la app abierta ya disparó la alerta, guarda
  `lastTriggeredAt` y el vigilante la omite durante dos minutos, y al revés.

La lógica está en `src/lib/alerts/watch.ts` y el cifrado push en
`src/lib/push/webpush.ts`, los dos con tests en la suite de la app. Este Worker
solo hace las peticiones.

## Puesta en marcha

1. En Supabase, SQL Editor: ejecuta `supabase/migrations/05_alerts.sql` y
   `06_push_subscriptions.sql`.
2. Genera las claves VAPID (una sola vez; cambiarlas invalida todas las
   suscripciones):

   ```bash
   node workers/alerts-watcher/scripts/vapid.mjs
   ```

3. En Vercel, añade `NEXT_PUBLIC_VAPID_PUBLIC_KEY` con la clave pública y
   vuelve a desplegar. Sin ella, el interruptor «Background alerts» no aparece.
4. Despliega el Worker:

   ```bash
   cd workers/alerts-watcher
   npx wrangler secret put SUPABASE_URL
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   npx wrangler secret put VAPID_PUBLIC_KEY
   npx wrangler secret put VAPID_PRIVATE_KEY
   npx wrangler secret put VAPID_SUBJECT      # mailto:tu-correo
   npx wrangler deploy
   ```

5. En la app: panel de alertas → «Background alerts». Cada dispositivo se
   suscribe por su cuenta. En iPhone solo funciona con la app añadida a la
   pantalla de inicio (iOS 16.4 o posterior).

Para probarlo en local: `npx wrangler dev --test-scheduled` y abre
`http://localhost:8787/__scheduled`.

La clave `service_role` salta las reglas de RLS: solo debe vivir como secreto
del Worker, nunca en la app ni en el repositorio.
