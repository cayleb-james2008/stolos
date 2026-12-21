import type { Clip, NewClip } from "../shared/types.ts";

export type Transport = (method: string, path: string, body?: unknown) => Promise<unknown>;

export function clipEndpoint(id: string): string {
  return "/api/clips/" + id;
}

export function fetchClip(transport: Transport, id: string): Promise<Clip> {
  return transport("GET", clipEndpoint(id)) as Promise<Clip>;
}

export function createClip(transport: Transport, input: NewClip): Promise<Clip> {
  return transport("POST", "/api/clips", input) as Promise<Clip>;
}
