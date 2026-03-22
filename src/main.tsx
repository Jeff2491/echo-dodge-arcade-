import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

if (typeof window !== "undefined") {
	const previousOnError = window.onerror;
	window.onerror = (message, source, lineno, colno, error) => {
		console.error("[window.onerror]", {
			message,
			source,
			lineno,
			colno,
			error,
		});
		if (typeof previousOnError === "function") {
			return previousOnError(message, source, lineno, colno, error);
		}
		return false;
	};

	const previousUnhandledRejection = window.onunhandledrejection;
	window.onunhandledrejection = (event) => {
		console.error("[window.onunhandledrejection]", {
			reason: event.reason,
			event,
		});
		if (typeof previousUnhandledRejection === "function") {
			return previousUnhandledRejection.call(window, event);
		}
		return;
	};
}

createRoot(document.getElementById("root")!).render(<App />);
