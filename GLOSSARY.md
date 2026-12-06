# Glosario

Palabras con un significado preciso en este proyecto. Si una nota o un archivo usa otra palabra para lo mismo, usá la de acá.

## Buzón de pedidos
Módulo único que recibe, no duplica, aplica, confirma y (si el tipo lo pide) vence los **pedidos** que el dueño hace desde el celular. Hay dos, uno en cada lado, con la misma idea:
- **Buzón del servidor** (`nube/buzon.js`): recibe el pedido del panel, lo guarda con su número, arma la cola de la PC, recibe las confirmaciones y vence lo que la PC no tomó.
- **Buzón de la PC** (`buzon-pc.js`, proceso principal): aplica los pedidos que llegan, los anota en el registro de su tipo, los audita y avisa a la ventana.
Cada **tipo** solo dice qué hacer con su pedido; el buzón se ocupa de todo lo demás. Diseño: Obsidian `Planes/Diseño - Buzón de pedidos`.

## Pedido
Algo que el dueño pide desde el celular y que solo la PC del local puede hacer: cambiar un precio, cobrar una deuda, cargar un horario (y, más adelante, transferir stock). Lleva un número (`opId`) que lo identifica: repetirlo nunca lo hace dos veces. Estados: `pendiente` → `aplicado` | `rechazado` | `revision` | `vencido`. **Nunca figura como aplicado sin la confirmación de la PC.**

## Tipo (de pedido)
La definición de una clase de pedido: cómo se valida, qué decide y aplica la PC, cuántos pendientes admite, si vence, qué aviso recibe la ventana y cómo se audita. Hoy: `precio` (sin vencimiento), `cobro` y `horario`. Un tipo nuevo se agrega escribiendo su definición; no hace falta tocar colas, números, confirmaciones ni vencimientos.

## Cartero
El transporte que lleva los pedidos del servidor a la PC y las confirmaciones de vuelta. Hoy es HTTP (la PC consulta cada cierto tiempo o al enviar datos); más adelante, tiempo real (Cloudflare Durable Objects). Cambiar el cartero no cambia los buzones ni los tipos.

## Cola
La lista de pedidos pendientes que el servidor le ofrece a la PC de un comercio (solo de los tipos que esa PC dice saber aplicar).

## Registro (de un tipo)
Lo ya resuelto de cada tipo, guardado en los datos de la PC (`preciosCel`, `cobrosCel`, `horariosCel`) y recortado. Es lo que hace que un pedido repetido no se aplique dos veces aunque se pierda la confirmación.
