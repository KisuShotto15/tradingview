# Grabador de muros de órdenes

Worker de Cloudflare que cada minuto toma una foto del libro spot de BTC en
Binance (BTCUSDT) y Coinbase (BTC-USD) y la guarda en Supabase. Con esto el
indicador «Order Walls» tiene historial también de las horas en que la app
estuvo cerrada.

- Una fila por exchange y minuto, con los tramos de $10 que tienen al menos
  10 BTC, a ±30% del precio.
- Se guarda 7 días (unas 2.900 filas pequeñas al día). La app carga las
  últimas 24 horas.
- En la app, un muro del servidor cuenta por lo mínimo que tuvo en dos fotos
  seguidas (filtro antispoof de un minuto). Donde el dispositivo estaba
  grabando él mismo, se usan sus columnas de 10 segundos, que son más finas.
- Profundidad: Binance da ±4–5% del precio (5000 niveles) y Coinbase sus
  1000 mejores niveles por lado. Con la app abierta, Coinbase llega a ±30%.
- Cabe en el plan gratis de Cloudflare: dos crons de 1 minuto (uno por
  exchange), 2.880 ejecuciones al día. Medido en frío, Binance usa ~6,5 ms de
  CPU y Coinbase ~2 ms (límite: 10 ms por ejecución). El plan gratis permite
  5 crons por cuenta; este usa 2 y el de alertas 1.

La lógica está en `src/lib/orderbook/server-history.ts`, con tests en la
suite de la app. Este Worker solo hace las peticiones.

## Puesta en marcha

1. En Supabase, SQL Editor: ejecuta `supabase/migrations/08_order_walls.sql`.
2. Despliega el Worker:

   ```bash
   cd workers/walls-recorder
   npx wrangler secret put SUPABASE_URL
   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
   npx wrangler deploy
   ```

3. Comprueba que graba: en Supabase, Table Editor → `order_wall_snapshots`
   debería tener dos filas nuevas por minuto. Si una falta, en Cloudflare →
   Workers → kisu-walls-recorder → Logs aparece el error del exchange.

Para probarlo en local: `npx wrangler dev --test-scheduled` y abre
`http://localhost:8787/__scheduled`.

La clave `service_role` salta las reglas de RLS: solo debe vivir como secreto
del Worker, nunca en la app ni en el repositorio.
