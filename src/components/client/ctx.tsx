"use client";
import { createContext, useContext } from "react";
export interface ClientCtx { id: string; client: any; role?: string; reload: () => void }
export const ClientContext = createContext<ClientCtx>({ id: "", client: null, reload: () => {} });
export const useClient = () => useContext(ClientContext);
