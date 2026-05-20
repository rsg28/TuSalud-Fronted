import { ScrollViewStyleReset } from 'expo-router/html';
import { type PropsWithChildren } from 'react';

/**
 * Root HTML para el export estático web.
 * Incluye viewport correcto para que en desktop el ancho reportado sea el real
 * y los estilos de PC (sidebar, maxWidth) se apliquen al abrir desde S3/CloudFront.
 */
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="es">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover"
        />
        <ScrollViewStyleReset />
        {/* Barra de scroll visible y legible en listas largas (p. ej. Ver pacientes en editar-pedido). */}
        <style
          dangerouslySetInnerHTML={{
            __html: `
.ver-pacientes-scroll-inner {
  scrollbar-gutter: stable;
  scrollbar-width: thin;
  scrollbar-color: #64748b #e8eef4;
}
.ver-pacientes-scroll-inner::-webkit-scrollbar {
  width: 12px;
}
.ver-pacientes-scroll-inner::-webkit-scrollbar-track {
  background: #e8eef4;
  border-radius: 10px;
  margin: 6px 0;
}
.ver-pacientes-scroll-inner::-webkit-scrollbar-thumb {
  background: #94a3b8;
  border-radius: 10px;
  border: 3px solid #e8eef4;
  min-height: 48px;
}
.ver-pacientes-scroll-inner::-webkit-scrollbar-thumb:hover {
  background: #64748b;
}
.ver-pacientes-scroll-inner.ver-pacientes-scroll-inner--dark {
  scrollbar-color: #94a3b8 #1e293b;
}
.ver-pacientes-scroll-inner.ver-pacientes-scroll-inner--dark::-webkit-scrollbar-track {
  background: #1e293b;
}
.ver-pacientes-scroll-inner.ver-pacientes-scroll-inner--dark::-webkit-scrollbar-thumb {
  background: #64748b;
  border-color: #1e293b;
}
.ver-pacientes-scroll-inner.ver-pacientes-scroll-inner--dark::-webkit-scrollbar-thumb:hover {
  background: #94a3b8;
}
`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
