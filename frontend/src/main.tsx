import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import "./index.css";
import { Layout } from "./components/Layout";
import Welcome from "./pages/Welcome";
import Setup from "./pages/Setup";
import NewRun from "./pages/NewRun";
import Board from "./pages/Board";
import TaskDetail from "./pages/TaskDetail";
import Variation from "./pages/Variation";
import Evidence from "./pages/Evidence";

const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } });

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Welcome /> },
      { path: "/setup", element: <Setup /> },
      { path: "/new", element: <NewRun /> },
      { path: "/runs/:runId", element: <Board /> },
      { path: "/runs/:runId/tasks/:taskId", element: <TaskDetail /> },
      { path: "/runs/:runId/variation", element: <Variation /> },
      { path: "/runs/:runId/evidence", element: <Evidence /> },
      { path: "*", element: <div className="text-slate-400">Page not found.</div> },
    ],
  },
]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </React.StrictMode>,
);
