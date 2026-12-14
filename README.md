# Integración ERP y marketplaces

Repositorio reutilizable NestJS 12 / ESM para conectar Laudus con Mercado Libre, Falabella, Paris y Ripley. Cada instalación corresponde a **un cliente**, con su propio entorno, configuración y base de datos. No es un servicio multiempresa que seleccione credenciales desde una petición.

## Preparación de una instalación

Requiere Node.js 24 o superior. El almacenamiento usa `node:sqlite`, incluido en Node; no requiere instalar un servidor SQL.

```sh
npm ci --ignore-scripts
cp .env.example .env
cp config/client.example.json config/client.json
npm run config:check
npm run start:dev
```

Si ya existen esos archivos, edítalos sin sobrescribirlos. `.env`, `config/client.json` y `data/` están excluidos de Git. No cambies las credenciales del cliente en el código fuente.

1. Genera `ADMIN_API_KEY` y `TOKEN_ENCRYPTION_KEY` **por separado**, con `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Guarda los valores en el entorno; conserva la clave de cifrado junto con la copia de seguridad de la base de datos.
2. Completa las credenciales y activa solamente las integraciones contratadas mediante `*_ENABLED=true`.
3. Cambia `clientId` y reemplaza los mapeos de ejemplo por IDs reales. No se crean ni se adivinan publicaciones a partir de un SKU.
4. Mantén `DRY_RUN=true` mientras revisas los planes. `WORKER_ENABLED=false` permite procesar un trabajo manualmente con `POST /sync/process`.
5. Para automatizar: configura `polling`, activa `WORKER_ENABLED=true`. Para escribir: además cambia `DRY_RUN=false` y solicita trabajos con `dryRun:false`. Cambiar el entorno no convierte trabajos de simulación en trabajos reales.

Sin `config/client.json`, la app inicia con el cliente `unconfigured`, sin mapeos ni automatización. Un archivo existente inválido detiene el arranque.

## Configuración por cliente

El esquema está en `src/config/client-config.service.ts`. Se carga al iniciar: reinicia el proceso después de editarlo.

- `mappings`: SKU de Laudus, `erpProductId`, canal, publicación/oferta y bodegas. `listingId` significa item ID en Mercado Libre, SellerSku en Falabella, SKU de variante de Paris y shop SKU en Ripley.
- `variationId`: para stock de una variante de Mercado Libre. El precio por variante requiere una política particular; no se modifica automáticamente el precio de todas las variantes.
- Stock publicable: suma de las bodegas seleccionadas, menos `safetyStock`, redondeada hacia abajo, con mínimo cero. Una bodega ausente o duplicada provoca error; no publica un cero por falta de datos.
- Precio: `unitPriceWithTaxes` de la lista seleccionada × `priceMultiplier` + `priceAdjustment`, redondeado hacia arriba al múltiplo `roundPriceTo`. La moneda debe coincidir y el resultado ser positivo. No se convierten monedas.
- Paris requiere `parisPriceType` y `parisStorePrice` para precios; obtén esos IDs de su cuenta. El API de precios actúa sobre las variantes del producto según el contrato de Cencosud: valida la agrupación de SKU al adaptar un cliente.
- `importableOrderStatuses`: lista explícita de estados por canal. Vacía por defecto: ningún estado se considera pagado o importable por inferencia.
- `orderDefaults`: `customerId`, `termId`, `pricesIncludeTax`, `vatRate` y `shippingMode` (`exclude` o `source`), con `branchId` y `sourceCode` opcionales. El cliente fijo es una política explícita de ventas de marketplace; implementar un resolver de clientes por RUT si esa instalación lo necesita. El importador crea pedidos, no emite automáticamente un DTE.
- `catalogTemplates`: objetos con los campos obligatorios del proveedor y sustituciones `{{sku}}`, `{{name}}`, `{{description}}`, `{{barcode}}`, `{{brand}}`, `{{active}}`. Se sustituyen datos; no se ejecutan expresiones. Para categorías, atributos, variantes y logística debes completar los datos propios del canal/cliente. Ripley recibe el CSV del operador en `providerPayload.csv`.
- `polling`: `enabled`, `intervalSeconds` (mínimo 60), `stock`, `prices`, `orders` y `ordersFrom` (ISO UTC, obligatorio para empezar a importar pedidos). El intervalo inicial sugerido es 900 segundos; ajústalo a las cuotas contratadas.

Para varios destinos del mismo SKU, indica `listingId` en el trabajo. Las publicaciones con el mismo SKU deben resolver a un único producto de ERP para importar una venta. No se sincronizan descuentos, promociones, reservas globales ni devoluciones fiscales de manera implícita.

## API administrativa

`/docs` contiene la referencia OpenAPI. Las rutas `/sync/*` y el inicio de OAuth requieren `Authorization: Bearer <ADMIN_API_KEY>`. `/health` verifica el proceso y `/ready` verifica el almacenamiento local; no certifican disponibilidad de todos los proveedores.

| Ruta                                       | Función                                                   |
| ------------------------------------------ | --------------------------------------------------------- |
| `GET /sync/status`                         | Cliente, canales, capacidades y automatización            |
| `GET /sync/erp/products?offset=0`          | Catálogo de Laudus                                        |
| `GET /sync/:channel/products?offset=0`     | Publicaciones/ofertas del canal                           |
| `POST /sync/jobs`                          | Registrar un trabajo durable                              |
| `GET /sync/jobs`                           | Últimos 50 trabajos, sin su payload                       |
| `GET /sync/jobs/:id`                       | Detalle del trabajo, incluido su payload                  |
| `POST /sync/process`                       | Procesar el siguiente trabajo y revisar un feed pendiente |
| `POST /sync/jobs/:id/retry`                | Reintentar un trabajo fallido o una simulación            |
| `POST /sync/jobs/:id/reconcile`            | Confirmar el ID externo de una operación incierta         |
| `POST /sync/jobs/:id/retry-after-review`   | Reencolar tras verificar que no se aplicó                 |
| `GET /sync/:channel/feeds/:id?type=offers` | Consultar un feed (`offers` o `products` en Ripley)       |

Ejemplo de simulación de stock (enviar con el header administrativo):

```json
{
  "channel": "mercadolibre",
  "kind": "inventory",
  "key": "stock-SKU-EJEMPLO-primera-revision",
  "payload": { "sku": "SKU-EJEMPLO" },
  "dryRun": true
}
```

`price` usa el mismo formato. `orders.pull` usa `payload:{"from":"2026-12-01T00:00:00Z","to":"2026-12-02T00:00:00Z","offset":0}`. Las páginas siguientes se encolan automáticamente. `order.import` recibe `payload.order` con el contrato normalizado; está pensado para adaptadores internos o importaciones administrativas confiables.

`catalog.create`, `catalog.update`, `invoice.upload`, `shipment.update`, `order.cancel`, `erp.customer` y `erp.invoice` reciben `payload:{"id":"ID externo cuando corresponda","providerPayload":{...}}`. El payload conserva el contrato del proveedor, no es un DTO universal inventado. Para catálogo desde Laudus, usa `payload.sku` y configura una plantilla. Para un DTE usa el DTO de Laudus completo; referencias al pedido, impuestos, folio y movimiento de stock deben definirse según la instalación.

Para PDF: Mercado Libre y Ripley usan `providerPayload.pdfBase64`; Mercado Libre espera un pack ID (o el order ID si no hay pack), PDF de máximo 1 MiB. Falabella usa los campos oficiales de SetInvoicePDF (`orderItemIds`, `invoiceNumber`, `invoiceDate`, `invoiceType`, `invoiceDocumentFormat`, `invoiceDocument`, `operatorCode`). Paris utiliza su formulario con URL del documento; no se descargan URLs arbitrarias en el servidor.

## OAuth y notificaciones de Mercado Libre

1. Registra como redirect URI HTTPS `https://tu-dominio/integrations/mercadolibre/oauth/callback`.
2. Solicita `GET /integrations/mercadolibre/oauth/authorize` con el header administrativo y abre la URL devuelta.
3. El callback consume un `state` de un solo uso y guarda los tokens cifrados. No devuelve tokens al navegador. Configura PKCE según la aplicación de Mercado Libre.
4. Opcionalmente configura la URL de notificaciones `https://tu-dominio/webhooks/mercadolibre/<MERCADOLIBRE_WEBHOOK_SECRET>` con un secreto aleatorio independiente de al menos 32 caracteres. El proxy debe ocultar esa ruta en logs de acceso. La ruta tiene un límite local de 120 solicitudes/minuto por IP; ajustar proxy/almacenamiento de rate limiting si la instalación lo necesita.

Las notificaciones `orders_v2` solo encolan el ID. Se comprueban vendedor y application ID, y se vuelve a consultar el pedido en la API autenticada antes de importar. No se usan importes del webhook ni se visita su `resource` como URL. Para otros canales funciona el polling; sus webhooks requieren adaptar la autenticación y el contrato de eventos de la cuenta.

## Cobertura y límites de los adaptadores

| Operación                         | Mercado Libre                          | Falabella              | Paris                          | Ripley                          |
| --------------------------------- | -------------------------------------- | ---------------------- | ------------------------------ | ------------------------------- |
| Catálogo y pedidos (lectura)      | Sí                                     | Sí                     | Sí                             | Sí                              |
| Stock y precios                   | Sí, items/stock de variantes           | ProductUpdate + feed   | API Cencosud                   | Importación parcial OF01 + feed |
| Crear/actualizar catálogo         | DTO Items / plantilla                  | XML / plantilla + feed | DTO de Cencosud / plantilla    | CSV del operador + importación  |
| Cargar documento                  | PDF por pack                           | SetInvoicePDF          | URL/formulario                 | OR74 PDF                        |
| Despachos                         | Solo envío custom                      | Marcar ready-to-ship   | Adaptación logística requerida | Tracking OR23                   |
| Cancelación solicitada por seller | Adaptación de reclamos/pagos requerida | SetStatusToCanceled    | Cancelación de ítems           | OR29                            |

El registro de capacidades rechaza operaciones no soportadas. No se inventa una operación de cancelación universal que pueda devolver dinero o emitir notas de crédito. La aceptación automática de órdenes en Mirakl, la confirmación de despacho OR24, reservas entre canales, reconciliación de cancelaciones hacia ERP, devoluciones y emisión/transmisión de DTE al SII requieren políticas de cliente adicionales. Los tipos de dominio iniciales para esos recursos siguen disponibles como contratos de extensión.

La normalización preserva SKU e importes recibidos; una falta de SKU, moneda, bodega, estado o política produce error. El importador referencia cada venta con `clientId:canal:cuenta:pedido` en `sourceOrderId`, consulta ese campo antes de crear y guarda el ID de Laudus. No agrupa automáticamente packs de Mercado Libre en un pedido: cada orden es independiente, por lo que debe acordarse la agrupación fiscal por pack en la adaptación.

## Fallos, reintentos y persistencia

- Simulaciones y ejecuciones reales tienen claves de deduplicación independientes. Reutilizar una clave con otro payload devuelve conflicto.
- Consultas y actualizaciones absolutas de stock/precio reintentan hasta cinco veces con backoff y `Retry-After`. Una escritura de creación o actualización no idempotente con resultado incierto pasa a `needs_review`.
- Un intento de creación de pedido queda registrado antes de llamar a Laudus. Ni otro trabajo ni un reinicio lo repiten si no existe conciliación.
- Para conciliar usa `{"externalId":"ID real verificado"}`. Para reintentar una operación confirmada como no aplicada usa `{"verifiedNotApplied":true}` en `retry-after-review`. Verifica primero el proveedor; una actualización parcial no equivale a no aplicada.
- Falabella y Ripley no se consideran completos al aceptar un feed. El worker consulta su resultado cada minuto y deja rechazos en revisión. Las importaciones de productos Ripley continúan como `submitted` aunque termine la transformación: esa etapa no certifica publicación/aprobación comercial.
- Tras una interrupción, un trabajo en ejecución pasa a revisión al vencer su lease de 30 minutos. Los locks SQLite coordinan procesos que comparten **el mismo archivo local**. No usar bases separadas para réplicas ni montar SQLite sobre un filesystem de red.
- Despliega inicialmente una réplica por cliente con volumen persistente. Para varias máquinas, sustituye la persistencia/cola por PostgreSQL y una cola compartida. Las interfaces y servicios están separados para esa adaptación.
- La base contiene información de pedidos y documentos. Restringe el disco, protege los backups y configura una política de retención según el cliente. La clave de cifrado de tokens no se genera ni se rota automáticamente.

## Verificación y despliegue

```sh
npm run build
npm run lint
npm test
npm run test:e2e
```

Las pruebas usan respuestas simuladas y SQLite aislado. No certifican permisos ni contratos particulares de cuentas externas. Antes de habilitar un cliente, valida sus respuestas reales en lectura y un flujo controlado por cada capacidad contratada. `laudus:test` y `mercadolibre:test` son comprobaciones externas explícitas, fuera de las suites automáticas.

El Dockerfile compila y ejecuta como usuario sin privilegios. Monta `config/client.json` como solo lectura, persiste `/app/data` e inyecta el entorno desde un gestor de secretos. CI ejecuta compilación, lint y pruebas. El puerto por defecto es 8080.

Observe está conectado al arranque y se habilita con claves válidas en producción. No se envía telemetría sin vinculación. Para vincular ejecuta `npx @nestjs/observe link`; conserva ambas claves fuera de Git. Regla de producción sugerida: cada referencia externa de venta crea como máximo un pedido en Laudus.

## Contratos consultados

- [OpenAPI de Laudus](https://api.laudus.cl/swagger/index.html) y [consultas POST /list](https://laudus.cl/ayuda/api/).
- [Mercado Libre: órdenes](https://developers.mercadolibre.cl/es_ar/gestiona-ventas), [documentos](https://developers.mercadolibre.cl/cargar-factura), [envíos custom](https://developers.mercadolibre.cl/es_cl/envios-personalizados).
- [Falabella: firma](https://developers.falabella.com/docs/signing-requests), [actualización](https://developers.falabella.com/docs/products/productupdate), [feeds](https://developers.falabella.com/docs/feeds/feedstatus), [SetInvoicePDF](https://developers.falabella.com/docs/orders/setinvoicepdf).
- [Paris / Cencosud Developer Portal](https://developers.ecomm.cencosud.com/), [OpenAPI público](https://back-dev-portal.ecomm.cencosud.com/documentations).
- [Mirakl Seller API](https://developer.mirakl.com/content/product/mmp/rest/seller/openapi3) y [SDK oficial](https://github.com/mirakl/sdk-php-shop/tree/master/docs/examples/shop), incluidos OF01, OR23, OR29 y OR74.
