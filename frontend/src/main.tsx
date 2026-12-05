import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, Link, Navigate, RouterProvider, useParams } from "react-router-dom";
import * as Tooltip from "@radix-ui/react-tooltip";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/kalam/400.css";
import "@fontsource/jetbrains-mono/400.css";
import "./index.css";
import { Layout } from "./components/Layout";
import { EmptyState } from "./components/ui";
import Home from "./pages/Home";
import Setup from "./pages/Setup";
import NewRun from "./pages/NewRun";
import LiveRun from "./pages/LiveRun";
import Tasks from "./pages/Tasks";
import Task from "./pages/Task";
import Compare from "./pages/Compare";
import Submit from "./pages/Submit";

const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } });

/** Old links (/variation, /evidence) keep working. */
function Moved({ to }: { to: string }) {
  const { runId } = useParams();
  return <Navigate to={`/runs/${runId}/${to}`} replace />;
}

function NotFound() {
  return (
    <EmptyState title="This page doesn't exist." action={<Link to="/" className="font-semibold text-accent hover:underline">Go to Home</Link>}>
      The link may be old. Everything is reachable from the menu on the left.
    </EmptyState>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/setup", element: <Setup /> },
      { path: "/new", element: <NewRun /> },
      { path: "/runs/:runId", element: <LiveRun /> },
      { path: "/runs/:runId/tasks", element: <Tasks /> },
      { path: "/runs/:runId/tasks/:taskId", element: <Task /> },
      { path: "/runs/:runId/compare", element: <Compare /> },
      { path: "/runs/:runId/submit", element: <Submit /> },
      { path: "/runs/:runId/variation", element: <Moved to="compare" /> },
      { path: "/runs/:runId/evidence", element: <Moved to="submit" /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}>
      <Tooltip.Provider delayDuration={250}>
        <RouterProvider router={router} />
      </Tooltip.Provider>
    </QueryClientProvider>
  </React.StrictMode>,
);
