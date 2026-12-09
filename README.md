# Grand Hill · Back Office

Login y dashboard interno. Vite + React + TypeScript, Supabase Auth, estilos del design system "Grand Hill".

## Desarrollo local

```bash
npm install
cp .env.example .env.local   # completa las dos variables
npm run dev
```

## Pruebas

```bash
npm test                # todas
npm test -- alerts      # solo los archivos cuyo nombre contiene "alerts"
```

Necesitan Node 22.6 o superior. No usan Supabase ni red: las de `tests/sql` aplican las migraciones reales en un Postgres en memoria (PGlite) y prueban permisos (RLS), triggers y funciones; las de `tests/unit` prueban los cálculos y reglas de la app y de las Edge Functions. Córrelas antes de cada PR, sobre todo si cambias una migración, un permiso o un cálculo de montos.

GitHub las corre solas (junto con la revisión de tipos) en cada PR a `main`: al abrirlo y en cada push posterior a su rama (`.github/workflows/tests.yml`). Un push a una rama sin PR no las corre. Si fallan, el PR muestra el check en rojo con el detalle. Una migración nueva se agrega a la lista de migraciones de las pruebas SQL que la necesiten.

## Variables de entorno

| Variable | Valor |
|---|---|
| `VITE_SUPABASE_URL` | Project URL de Supabase |
| `VITE_SUPABASE_ANON_KEY` | Clave publishable (anon). Nunca la `service_role`. |

## Despliegue en Netlify

1. Sube este proyecto a un repositorio privado de GitHub.
2. En Netlify: Add new site > Import from Git. El build (`npm run build`) y el directorio (`dist`) ya están en `netlify.toml`.
3. En Site configuration > Environment variables agrega las dos variables de arriba.
4. En Domain management agrega `app.grandhillcorp.com` y crea en el DNS el registro que Netlify indique.

## Configuración en Supabase (Authentication > URL Configuration)

- **Site URL:** `https://app.grandhillcorp.com`
- **Redirect URLs:** `https://app.grandhillcorp.com/**` y `http://localhost:5173/**`
- **Sign In / Providers > Email:** desactivar "Allow new users to sign up" para que nadie pueda registrarse. Los usuarios se crean desde Authentication > Users.

## Base de datos y roles

1. En Supabase abre **SQL Editor**, pega el contenido de `supabase/migrations/0001_foundations.sql` y ejecútalo (una sola vez).
   Después haz lo mismo con `supabase/migrations/0002_projects.sql` (proyectos, subcontratistas asignados y movimientos).
   Y luego con `supabase/migrations/0003_leads.sql` (leads, responsables, seguimientos y actividad).
   Luego `supabase/migrations/0004_convert_lead.sql` (convierte un lead en cliente + bid en una sola transacción).
   Luego `supabase/migrations/0005_subcontractor_portal.sql` (portal y revisión de documentos). Aplícala **antes** de desplegar la versión de la app que la usa.
   Luego `supabase/migrations/0006_email_alerts.sql` (registro y programación de alertas por correo; no envía nada hasta activarlas).
   Luego `supabase/migrations/0007_settings.sql` (configuración editable desde la app). Aplícala **antes** de desplegar la versión de la app que la usa.
   Luego `supabase/migrations/0008_change_orders.sql` (órdenes de cambio de los proyectos y su detalle en el portal). Aplícala **antes** de desplegar la versión de la app que la usa.
   Luego `supabase/migrations/0009_change_order_decisions.sql` (quién aprobó o rechazó cada orden). Aplícala **antes** de desplegar la app y la función `email-alerts` que la usan.
   Luego `supabase/migrations/0010_record_links.sql` (enlaces a archivos de bids y proyectos en Google Drive; no usa Storage). Aplícala **antes** de desplegar la versión de la app que la usa.
   Luego `supabase/migrations/0011_estimates.sql` (cotizaciones de subcontratistas y conceptos del estimado de cada bid). Aplícala **antes** de desplegar la versión de la app que la usa.
   Luego `supabase/migrations/0012_proposal_settings.sql` (datos de la empresa, condiciones y vigencia de la propuesta al cliente). Aplícala **antes** de desplegar la versión de la app que la usa.
   Luego `supabase/migrations/0013_proposal_links.sql` (enlace para que el cliente acepte o rechace la propuesta en línea). Aplícala **antes** de desplegar la app, y vuelve a desplegar `email-alerts` para avisar al equipo de cada respuesta.
   Luego `supabase/migrations/0014_proposal_emails.sql` (registro de las propuestas enviadas por correo desde la app). Aplícala **antes** de desplegar la app y despliega la función `send-proposal` (ver "Envío de propuestas por correo").
   Luego `supabase/migrations/0015_staff_language.sql` (idioma de los avisos al equipo: resumen diario, respuestas a propuestas y nota de las solicitudes del sitio web). Aplícala **antes** de desplegar la app y vuelve a desplegar `email-alerts` y `website-lead`.
   Luego `supabase/migrations/0016_social_posts.sql` (planificador de contenido para redes: publicaciones, sus imágenes y videos en el bucket privado `social-media`, y el ajuste de aprobación). Aplícala **antes** de desplegar la app.
   Luego `supabase/migrations/0017_social_publishing.sql` (publicación automática en Facebook e Instagram: registro por red y tarea cada 5 minutos). Aplícala **antes** de desplegar la app; no publica nada hasta conectar Meta y activarlo (ver "Publicación en Facebook e Instagram").
   Por último `supabase/migrations/0018_meta_messages.sql` (mensajes de Messenger e Instagram como leads). Aplícala **antes** de desplegar `meta-webhook` (ver "Mensajes de Facebook e Instagram").
   Después `supabase/migrations/0019_meta_replies.sql` (responder esos mensajes desde el lead). Aplícala **antes** de desplegar la versión de `social-publish` que envía respuestas.
   Después `supabase/migrations/0020_meta_contact.sql` (nombre distinto para cada conversación y email o teléfono tomados del mensaje); luego vuelve a desplegar `meta-webhook`.
   Después `supabase/migrations/0021_card_subscribers.sql` (suscriptores de las tarjetas de presentación como leads y lista de correo). Aplícala **antes** de desplegar la app y la versión de `website-lead` que la usa (ver "Suscriptores desde las tarjetas de presentación").
   Después `supabase/migrations/0022_leads_realtime.sql` (los leads se actualizan solos con Supabase Realtime: mensajes nuevos en el lead abierto, la lista y un contador junto a Leads en el menú). Aplícala **antes** de desplegar la app; sin ella la app funciona igual, pero hay que recargar.
   Después `supabase/migrations/0023_reviewer_role.sql` (rol **Revisor** para revisores externos como Meta: solo leads). Aplícala y luego vuelve a desplegar `admin-users` (acepta el rol) y `social-publish` (deja responder al revisor):
   ```bash
   supabase functions deploy admin-users
   supabase functions deploy social-publish --no-verify-jwt
   ```
   Después `supabase/migrations/0024_proposal_translations.sql` (versiones en español de los textos de la propuesta). Aplícala **antes** de desplegar la app y despliega la función `translate` (ver "Propuestas en español").
2. Despliega la función de gestión de usuarios (ver abajo). Desde ese momento, un super admin invita, cambia roles y quita accesos en **Equipo** (`/equipo`), sin entrar a Supabase.

| Rol | Acceso |
| --- | --- |
| `super_admin` | Todo, incluida la gestión del equipo y los roles, y la **Configuración** (`/configuracion`) |
| `admin` | Bids, clientes, subcontratistas y proyectos; no cambia roles |
| `subcontractor` | Solo su portal (`/portal`): su empresa, sus documentos, sus trabajos y sus pagos. Sube documentos para aprobación y edita su contacto |
| `reviewer` | Solo **Leads** (migración 0023): los ve con su historial, cambia etapa y seguimiento, anota y responde mensajes de Messenger e Instagram. No crea, convierte ni borra leads, y la base de datos le cierra todo lo demás (bids, clientes, proyectos, subcontratistas, contenido, configuración). Para revisores externos como Meta App Review; quítale el acceso al terminar |

Un usuario sin fila en `profiles` inicia sesión pero no ve nada. La seguridad real vive en las políticas RLS de Postgres; el menú solo refleja lo que cada rol puede hacer.

## Gestión de usuarios (función `admin-users`)

Invitar personas y quitar accesos necesita la clave `service_role`, que nunca debe estar en el navegador. Por eso vive en una Edge Function de Supabase (`supabase/functions/admin-users/index.ts`) que solo atiende a un `super_admin` con sesión iniciada. Supabase le entrega la clave automáticamente; no hay que configurar ninguna variable.

Despliegue con la CLI (una vez, y de nuevo cada vez que cambie el archivo):

```bash
supabase login
supabase link --project-ref <ID_DEL_PROYECTO>
supabase functions deploy admin-users
```

Alternativa sin CLI: Supabase > **Edge Functions** > **Deploy a new function** > **Via Editor**, nombre `admin-users`, pega el contenido del archivo y despliega.

Después revisa en Supabase:

- **Authentication > URL Configuration**: las Redirect URLs deben incluir `/restablecer` (los patrones `/**` de arriba ya lo cubren). La invitación lleva a esa página para crear la contraseña.
- **Authentication > Emails**: el correo incluido de Supabase envía pocos mensajes por hora. Para invitar a varias personas seguidas, configura un SMTP propio.

Sin la función desplegada, **Equipo** sigue mostrando los roles y permite cambiarlos, y avisa que falta la función para invitar y quitar accesos.

## Formulario del sitio web (función `website-lead`)

Cada solicitud del formulario de cotización de `grandhillcorp.com/contact` crea un lead: origen **Sitio web**, etapa **Nuevo**, responsable el elegido en **Configuración**, seguimiento **hoy**, el servicio y los detalles en "Qué necesita" y el mensaje completo en su historial. Si ya hay un lead abierto con el mismo correo, el mensaje se agrega a ese lead en lugar de duplicarlo.

Netlify sigue recibiendo el formulario, filtrando el spam y enviando el correo de aviso como siempre. Además avisa a la función `supabase/functions/website-lead` con un webhook firmado; la función rechaza todo lo que no traiga la firma de Netlify.

1. Despliega la función. Va sin verificación de sesión de Supabase (Netlify no tiene sesión); la protege la firma:

```bash
supabase functions deploy website-lead --no-verify-jwt
```

2. Crea el secreto compartido. Este comando lo genera, lo guarda en Supabase y lo deja copiado en el portapapeles para pegarlo en Netlify:

```bash
S=$(openssl rand -hex 32) && supabase secrets set NETLIFY_WEBHOOK_SECRET="$S" && printf %s "$S" | pbcopy && unset S
```

3. En Netlify, en el sitio **grandhillcorp.com**: **Site configuration > Notifications > Emails and webhooks > Form submission notifications > Add notification > HTTP POST request**.
   - Event to listen for: **New form submission**
   - URL to notify: `https://<ID_DEL_PROYECTO>.supabase.co/functions/v1/website-lead`
   - Form: **quote**
   - JWS secret token: pega el secreto del paso 2
4. Envía una prueba desde `grandhillcorp.com/contact`. En segundos debe aparecer el lead en **Leads** y en **Seguimientos de leads** del Resumen.

La notificación por correo de Netlify no se toca: sigue llegando igual.

### Suscriptores desde las tarjetas de presentación

Cada tarjeta tiene un código QR que abre `grandhillcorp.com/card/<persona>`. Ahí, el bloque "Stay in touch" envía el formulario `card-subscribe` de Netlify. La misma función `website-lead` lo recibe y, solo si la casilla de consentimiento está marcada:

- agrega a la persona a **Suscriptores** (`/suscriptores`) con la fecha de su consentimiento. Si se suscribe de nuevo, se renueva el consentimiento y se anula una baja anterior;
- crea un lead con origen **Tarjeta de presentación**, etapa **Nuevo**, seguimiento en 7 días y la suscripción en su historial, asignado a la persona de esa tarjeta. Si la tarjeta no tiene responsable, va al responsable de los leads del sitio web. Si ya hay un lead abierto con ese correo, la suscripción se anota en ese lead.

En **Suscriptores** se ven los activos y las bajas, se marca una baja ("Dar de baja") y se descargan los activos en CSV para la herramienta de correo. Abajo, un super admin elige el responsable de cada tarjeta. Las tarjetas nuevas que se agreguen al sitio aparecen solas con su primera suscripción, sin responsable hasta que alguien lo elija.

Para activarlo, después de aplicar la migración 0021:

1. Vuelve a desplegar la función: `supabase functions deploy website-lead --no-verify-jwt`
2. En Netlify, en el sitio **grandhillcorp.com**, agrega otra notificación igual a la del paso 3 de arriba (**HTTP POST request**, misma URL, mismo JWS secret token), pero con Form: **card-subscribe**.
3. Haz una prueba desde `grandhillcorp.com/card/adrian` con un correo tuyo y la casilla marcada. Debe aparecer en **Suscriptores** y en **Leads**.

Antes del primer envío de correos, revisa que cada correo incluya un enlace para darse de baja; la página del sitio lo promete ("Unsubscribe anytime"). Las bajas que lleguen por otra vía se marcan a mano en **Suscriptores**.

Para que los leads de la web vayan a otra persona, cámbiala en **Configuración > Leads del sitio web**. El secreto `WEBSITE_LEAD_OWNER` solo se usa si la migración 0007 no está aplicada.

## Alertas por correo (función `email-alerts`)

| Quién | Qué recibe | Cuándo |
| --- | --- | --- |
| Admins y super admins | Documentos por revisar, vencidos o por vencer, y órdenes de cambio por aprobar | Resumen de lunes a viernes por la mañana (Florida), solo si hay pendientes |
| Responsable del lead | Sus seguimientos de hoy o atrasados | En ese mismo resumen |
| Super admins | Además, los leads sin responsable | En ese mismo resumen |
| Subcontratista con login | Su COI o licencia en cada fecha de aviso y al vencer | Días laborables por la mañana |
| Subcontratista con login | Documento aprobado o rechazado, con el motivo | Hasta 15 minutos después de la revisión |
| Subcontratista con login | Orden de cambio aprobada que cambia su monto acordado, con el nuevo total | Hasta 15 minutos después de aprobarla |
| Quien creó el enlace y los super admins | Un cliente aceptó o rechazó una propuesta, con su nombre, correo y comentario | Hasta 15 minutos después de la respuesta |

Los subcontratistas sin login no reciben correos. La hora del resumen, quién lo recibe, los días de aviso y los correos a subcontratistas se cambian en **Configuración** (por defecto: 8:00 a. m., todo el equipo, 30, 15 y 7 días, avisos a subcontratistas encendidos).

1. En [Resend](https://resend.com), verifica el subdominio `updates.grandhillcorp.com` agregando sus registros DNS y crea una API key con permiso **Sending access**.
2. Aplica `supabase/migrations/0006_email_alerts.sql` en el SQL Editor.
3. Guarda la clave de Resend:

```bash
read -rs "K?Clave de Resend: " && supabase secrets set RESEND_API_KEY="$K" && unset K
```

4. Crea el secreto de la programación. Queda en la variable `S` de esa terminal y copiado en el portapapeles:

```bash
S=$(openssl rand -hex 32) && supabase secrets set ALERTS_CRON_SECRET="$S" && printf %s "$S" | pbcopy
```

5. Despliega la función:

```bash
supabase functions deploy email-alerts --no-verify-jwt
```

6. Prueba sin avisar a nadie. El primero solo cuenta lo que se enviaría; el segundo manda una muestra de cada tipo a tu correo:

```bash
curl -s -X POST https://<ID_DEL_PROYECTO>.supabase.co/functions/v1/email-alerts -H "x-alerts-secret: $S" -H "Content-Type: application/json" -d '{"dry_run":true}'
```

```bash
curl -s -X POST https://<ID_DEL_PROYECTO>.supabase.co/functions/v1/email-alerts -H "x-alerts-secret: $S" -H "Content-Type: application/json" -d '{"preview_to":"tu@correo.com"}'
```

7. Activa los envíos en el SQL Editor, pegando el secreto del paso 4:

```sql
select vault.create_secret('PEGA_AQUI_EL_SECRETO', 'email_alerts_secret');
```

8. Ajusta el resto en **Configuración**. El secreto `ALERTS_SUBS_ENABLED` solo se usa si la migración 0007 no está aplicada.

Secretos opcionales: `ALERTS_FROM` (remitente, por defecto `Grand Hill <alerts@updates.grandhillcorp.com>`), `ALERTS_REPLY_TO` (buzón real para las respuestas, porque `updates` no recibe correo) y `APP_URL`. Para pausar todo: `select cron.unschedule('email-alerts');`. Cada envío queda registrado en la tabla `email_log`.

## Envío de propuestas por correo (función `send-proposal`)

En el panel **Propuesta al cliente** de cada bid, cada enlace abierto tiene **Enviar por correo**: destinatario (precargado con el correo del cliente), hasta 5 correos en copia y un mensaje sugerido en el idioma de la propuesta, editable. El correo lleva el botón para abrir y aceptar la propuesta, el total y la vigencia. Sale desde `proposals@updates.grandhillcorp.com` con Resend; las respuestas del cliente van al buzón de la empresa (`PROPOSALS_REPLY_TO`, o si no existe `ALERTS_REPLY_TO`) y quien la envía recibe una copia oculta. Cada envío queda en la tabla `proposal_emails` y se ve en la propuesta.

Solo la usan super admins y admins con sesión iniciada, así que va **con** verificación de sesión. Usa el `RESEND_API_KEY` que ya está configurado para las alertas:

```bash
supabase functions deploy send-proposal
```

Secretos opcionales: `PROPOSALS_FROM` (remitente), `PROPOSALS_REPLY_TO` y `APP_URL` (por defecto `https://app.grandhillcorp.com`). Sin la función desplegada, el botón avisa que el envío todavía no está activo.

## Propuestas en español (función `translate`)

El equipo escribe los bids en inglés. Al ver una propuesta en **Español**, la app avisa cuántos textos aún no tienen versión en español (título, alcance, partidas, unidades y términos) y abre **Textos en español**: cada texto en inglés con su campo en español. **Traducir los textos que faltan** los llena con Claude (Claude Opus 5.5, esfuerzo bajo; centavos por propuesta) y una persona los revisa y pulsa **Guardar**. Lo que quede vacío se muestra en inglés. Los términos en español también se editan en **Configuración** y solo los cambia un super admin. Las propuestas ya enviadas no cambian: cada enlace guarda su versión.

La función solo traduce, no guarda nada, y la usan super admins y admins con sesión iniciada, así que va **con** verificación de sesión. Necesita una clave de la API de Anthropic (Claude Console > API keys), guardada como secret:

```bash
supabase secrets set ANTHROPIC_API_KEY=...
supabase functions deploy translate
```

Sin la función o sin la clave, el botón avisa que la traducción aún no está configurada, y los textos se pueden escribir a mano.

## Publicación en Facebook e Instagram (función `social-publish`)

Publica las publicaciones programadas en `/contenido` en la Página de Facebook de Grand Hill y en su cuenta profesional de Instagram (vinculada a la Página). Cada 5 minutos `pg_cron` llama a la función, que publica lo que ya llegó a su hora; también se puede usar **Publicar ahora** en cada publicación programada. El resultado queda por red en la ficha de la publicación ("Publicación en redes") y, si falla, en el calendario ("No se pudo publicar") con **Reintentar**. LinkedIn y Google siguen siendo a mano.

Reglas de Meta que la app avisa antes de publicar: Instagram necesita al menos una imagen o video, solo acepta imágenes JPG, hasta 10 archivos y 2200 caracteres; en Facebook un video va solo. Un video de Instagram puede tardar unos minutos: queda "preparando el video" y la siguiente pasada lo publica.

Conexión con Meta (una vez, como administrador del portafolio comercial de Grand Hill):

1. **Instagram vinculado a la Página.** En la Página de Facebook: Configuración > Cuentas vinculadas > Instagram. La cuenta de Instagram debe ser profesional (empresa o creador).
2. **App de Meta.** En developers.facebook.com > Mis apps > Crear app, de tipo **Business** (empresa) y asociada al portafolio de Grand Hill. Agrega los permisos `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish` y `business_management`. Pásala a modo **Activo/Live** (pide una URL de política de privacidad, por ejemplo la del sitio web); en modo desarrollo lo publicado puede quedar visible solo para quienes tienen rol en la app.
3. **Usuario del sistema y token.** En business.facebook.com > Configuración del negocio > Usuarios > Usuarios del sistema: crea uno (rol administrador), asígnale la **Página** (control total), la **cuenta de Instagram** y la **app**. Luego **Generar token**: elige la app, caducidad **Nunca** y marca los permisos del paso 2. Copia el token (solo se muestra una vez).
4. **ID de la Página.** En Configuración del negocio > Cuentas > Páginas, selecciona la Página: el identificador aparece en el panel.
5. **Secretos y despliegue** (desde la carpeta del proyecto). La función usa el mismo `ALERTS_CRON_SECRET` y el secreto de Vault `email_alerts_secret` de las alertas por correo, que ya existen:

```bash
supabase secrets set META_ACCESS_TOKEN=EL_TOKEN META_PAGE_ID=EL_ID_DE_LA_PAGINA
```

```bash
supabase functions deploy social-publish --no-verify-jwt
```

6. En **Configuración > Contenido para redes**, pulsa **Probar conexión**: debe mostrar el nombre de la Página y la cuenta de Instagram. Después activa **Publicar automáticamente en Facebook e Instagram** y guarda.
7. Prueba con una publicación de prueba programada para dentro de unos minutos (o con **Publicar ahora**), revisa que se vea en ambas redes con una cuenta que no administre la Página, y bórrala de las redes.

Sin el paso 6 activado no se publica nada automáticamente. Si el token deja de funcionar (por ejemplo, alguien quita el acceso del usuario del sistema), las publicaciones quedan en "No se pudo publicar" con el mensaje de Meta.

## Mensajes de Facebook e Instagram (función `meta-webhook`)

Quien escribe a la Página de Grand Hill (Messenger) o a @grandhillcorp (Instagram Direct) entra como **lead**, igual que una solicitud del sitio web: origen Facebook o Instagram, etapa "Nuevo", seguimiento hoy, el mensaje en su historial y el responsable por defecto de **Configuración**. Los mensajes siguientes de esa persona se agregan al mismo lead mientras siga abierto; si ya se convirtió o se perdió, uno nuevo abre otro lead. Cada mensaje nuevo trae el seguimiento a hoy. Meta avisa cada mensaje a la función con un webhook firmado con el secreto de la app.

Conexión (después de "Publicación en Facebook e Instagram"; mismos app de Meta y usuario del sistema):

1. **Permisos de la app.** En developers.facebook.com > la app > Casos de uso: en "Administrar mensajes y contenido en Instagram" pulsa **Add required messaging permissions** (`instagram_manage_messages`). Agrega también `pages_messaging` y `pages_manage_metadata` (caso de uso de la Página o "Interactuar con clientes en Messenger").
2. **Token nuevo.** En Configuración del negocio > Usuarios del sistema > grand_hill_backoffice > **Generar token**, con los permisos de antes más `pages_messaging`, `pages_manage_metadata` e `instagram_manage_messages`. Reemplaza el secreto `META_ACCESS_TOKEN` en Supabase (Edge Functions > Secrets).
3. **Secretos de la función.** En Supabase > Edge Functions > Secrets: `META_APP_SECRET` (la app > Configuración de la app > Básica > Clave secreta) y `META_VERIFY_TOKEN` (una frase aleatoria que inventas; por ejemplo el resultado de `openssl rand -hex 24`).
4. **Despliegue:**

```bash
supabase functions deploy meta-webhook --no-verify-jwt
```

```bash
supabase functions deploy social-publish --no-verify-jwt
```

5. **Webhooks en la app de Meta.** En la configuración de webhooks del caso de uso de Instagram (y en el de la Página): URL de devolución `https://<ID_DEL_PROYECTO>.supabase.co/functions/v1/meta-webhook` y el mismo `META_VERIFY_TOKEN`. Suscribe el campo **messages** en el objeto **Instagram** y en el objeto **Page**.
6. **Instagram:** en la app de Instagram de @grandhillcorp, Configuración > Mensajes y respuestas a historias > Controles de mensajes > Herramientas conectadas > **Permitir acceso a los mensajes**.
7. En la app, **Configuración > Leads del sitio web y redes > Conectar mensajes**: suscribe la Página a la app y debe decir "Conectado".
8. Prueba escribiendo desde otra cuenta a la Página y a @grandhillcorp: en unos segundos aparecen los leads en `/leads`.

### Responder desde el lead

El lead que vino de Messenger o Instagram tiene arriba de su historial una caja **Responder por Messenger / Instagram**. El texto sale por la API de Meta en la misma conversación (también se ve en Business Suite), queda en el historial con quién lo envió y un lead "Nuevo" pasa a "Contactado". Lo envía `social-publish` (acción `reply_message`) con el token de la Página; no necesita permisos nuevos.

Meta solo permite responder hasta **24 horas después del último mensaje de la persona**; pasado ese plazo la caja lo avisa y deja el enlace a Meta Business Suite. Solo texto, hasta 1000 caracteres. Hasta que Meta apruebe el App Review (acceso avanzado), solo funciona con personas que tengan rol en la app de Meta.

Para activarlo: aplica `0019_meta_replies.sql` y vuelve a desplegar `social-publish`:

```bash
supabase functions deploy social-publish --no-verify-jwt
```

### Leads en vivo

Con la migración `0022_leads_realtime.sql`, la app escucha los cambios con Supabase Realtime y no hace falta recargar:

- **Lead abierto:** el mensaje que llega por Messenger o Instagram aparece en la actividad al momento, igual que el email o teléfono que el webhook llena y los cambios de otra persona del equipo.
- **Lista de Leads:** los leads nuevos aparecen solos y "Última actividad" se actualiza.
- **Novedades:** un contador junto a **Leads** en el menú (y en el título de la pestaña, "(2) Grand Hill · Back Office") cuenta los leads con un mensaje nuevo o creados sin el equipo (formulario web, tarjetas); en la lista llevan un cuadrito rojo. Abrir el lead lo quita. Se guarda solo mientras la app está abierta: al recargar empieza en cero.

Realtime respeta Row Level Security: cada persona solo recibe lo que ya puede ver. Si la conexión se corta (el equipo se suspende, se cae la red), al volver la página recarga sus datos.

### Distinguir a cada persona

Meta solo comparte el nombre de quien escribe (y su @usuario en Instagram) cuando la app tiene acceso avanzado, y nunca su email ni su teléfono. Por eso (migración `0020_meta_contact.sql`):

- Sin nombre, el lead se llama **"Messenger · 4821"** o **"Instagram · 0937"** (final del identificador que Meta da a cada persona), distinto para cada conversación. Cuando el nombre llega en un mensaje posterior, reemplaza ese nombre provisional; nunca un nombre que el equipo escribió.
- Si la persona escribe su email o teléfono en un mensaje, se llena el campo del lead que esté vacío.
- En Messenger, la caja de respuesta tiene **Incluir botones para que comparta su email y teléfono**: Messenger le muestra su propio email y teléfono, y al tocarlos llegan como mensaje y llenan el lead. Messenger quita los demás botones en cuanto la persona toca uno, así que `meta-webhook` le pide en automático el dato que aún falta, con su propio botón ("¡Gracias! ¿Y tu teléfono? / Thanks! And your phone number?"), y lo anota en el historial. Solo lo hace tras tocar uno de estos botones, nunca por un mensaje escrito. Instagram no tiene estos botones; ahí, pídelos en el texto.
- En Instagram, el @usuario del encabezado del lead abre su perfil.

Para activarlo: aplica `0020_meta_contact.sql` y vuelve a desplegar `meta-webhook` y `social-publish`:

```bash
supabase functions deploy meta-webhook --no-verify-jwt
```

```bash
supabase functions deploy social-publish --no-verify-jwt
```

## Rutas

- `/login` inicio de sesión y recuperación de contraseña
- `/restablecer` destino del enlace del correo de recuperación
- `/bids/:id/propuesta` propuesta al cliente, lista para imprimir o guardar como PDF, y creación del enlace para el cliente (solo equipo)
- `/p/:token` propuesta que abre el cliente para aceptarla o rechazarla, sin cuenta (pública; el token es la llave)
- `/` redirige según el rol
- `/dashboard`, `/leads`, `/bids`, `/clientes`, `/subcontratistas`, `/proyectos` personal interno (super admin y admin), cada uno con `/nuevo`, `/:id` y `/:id/editar`
- `/proyectos/nuevo?bid=<id>` crea un proyecto copiando los datos de un bid ganado
- `/exportar` CSV para contabilidad (super admin y admin): movimientos, proyectos, órdenes de cambio y subcontratistas, en formato Excel o, para movimientos y subcontratistas, listo para importar en QuickBooks
- `/contenido` planificador de redes (super admin y admin): calendario mensual en hora de Florida, ideas sin fecha y publicaciones por aprobar; `/contenido/nuevo` y `/contenido/:id` para crear, programar, aprobar o devolver y marcar como publicada. Si en **Configuración** se activa la aprobación, lo que programa un admin espera a un super admin (lo aplica la base de datos). Con Meta conectado, Facebook e Instagram se publican solos a la hora programada (ver "Publicación en Facebook e Instagram"); LinkedIn y Google, a mano
- `/equipo` solo super admin
- `/portal` solo subcontratistas
