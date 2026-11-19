import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./styles/founder-dashboard.css";

const root = document.getElementById("founder-react-root");
if (!root) throw new Error("Founder dashboard mount element was not found.");
createRoot(root).render(<StrictMode><App /></StrictMode>);
