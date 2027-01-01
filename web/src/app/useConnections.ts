// The model connections (ChatGPT, OpenCode Go). Asked for when the run opens, when the lists are shown and when one may offer others.
import { useCallback, useEffect, useState } from "react";
import { api, errText } from "@/lib/api";
import type { ConnectionId, ConnectionInfo } from "@/lib/types";

export function useConnections(offers: number) {
  const [connections, setConnections] = useState<ConnectionInfo[]>([]);

  const load = useCallback(async () => {
    try {
      setConnections((await api<{ connections: ConnectionInfo[] }>("/api/connections")).connections);
    } catch {
      /* Without the list the picker shows the run's model and nothing else to pick. */
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, offers]);

  /** Returns why it failed, or "" when the server accepted the key. The key is never kept here. */
  const connect = useCallback(async (id: ConnectionId, key: string): Promise<string> => {
    try {
      // A refused key comes back as a normal answer in state "error", with the reason.
      const after = await api<ConnectionInfo>("/api/connections/" + id, { key });
      if (after.state === "error") return after.note ?? "That key was not accepted.";
      await load();
      return "";
    } catch (e) {
      return errText(e);
    }
  }, [load]);

  const forget = useCallback(async (id: ConnectionId) => {
    await api("/api/connections/" + id + "/forget", {});
    await load();
  }, [load]);

  return { connections, load, connect, forget };
}

export type Connections = ReturnType<typeof useConnections>;
