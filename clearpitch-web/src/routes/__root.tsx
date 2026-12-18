import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import type { ReactNode } from "react";

import appCss from "../styles.css?url";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="ios-glass w-full max-w-md p-8 text-center">
        <div className="font-mono-tech text-xs font-semibold uppercase tracking-widest text-[#0071e3]">
          OUTSIDE BOUNDARY · 404
        </div>
        <h1 className="mt-2 text-5xl font-extrabold tracking-tight text-[#0f2644]">404</h1>
        <h2 className="mt-2 text-lg font-bold text-[#0f2644]">
          Ball Lost Over the Sightscreen
        </h2>
        <p className="mt-2 text-sm text-[#425d7c]">
          That pitch route does not exist. Head back to the pavilion to check India air quality and
          practice windows.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#0071e3] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#005ec2]"
          >
            Return to Pavilion
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="ios-glass w-full max-w-md p-8 text-center">
        <div className="font-mono-tech text-xs font-semibold uppercase tracking-widest text-[#e11d48]">
          RAIN DELAY · RENDER ERROR
        </div>
        <h1 className="mt-2 text-xl font-extrabold text-[#0f2644]">Unable to Load ClearPitch</h1>
        <p className="mt-2 text-sm text-[#425d7c]">
          Something went wrong while rendering this view. Try refreshing or return to the pavilion.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#0071e3] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#005ec2]"
          >
            Try Again
          </button>
          <Link
            to="/"
            className="ios-glass-soft inline-flex min-h-[44px] items-center justify-center rounded-full px-5 py-2.5 text-sm font-semibold text-[#0f2644] transition-colors hover:bg-white/80"
          >
            Return to Pavilion
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#b8def8" },
      { title: "ClearPitch — Winter Smog Practice Planner" },
      {
        name: "description",
        content:
          "Smog-aware winter cricket practice planner for campus grounds across India using OpenAQ station data and CPCB PM2.5 AQI.",
      },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Archivo+Black&family=IBM+Plex+Mono:wght@500;600;700&family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap",
      },
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
    </QueryClientProvider>
  );
}
