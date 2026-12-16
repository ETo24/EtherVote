import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import { WalletProvider } from "./lib/wallet.jsx";
import { AuthProvider } from "./lib/auth.jsx";
import { TxProvider } from "./lib/tx.jsx";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <WalletProvider>
        <AuthProvider>
          <TxProvider>
            <App />
          </TxProvider>
        </AuthProvider>
      </WalletProvider>
    </BrowserRouter>
  </StrictMode>
);
