import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { GitRepo } from "./git";

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, ko) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => ok(data));
    req.on("error", ko);
  });
}

function send(res: ServerResponse, code: number, body: unknown) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

export function gitApiPlugin(repoDir: string): Plugin {
  return {
    name: "cdiff-git-api",
    configureServer(server) {
      const repoPromise = GitRepo.open(repoDir);
      repoPromise.catch(() => {}); // l'erreur est renvoyée à chaque requête
      server.middlewares.use("/api", async (req, res) => {
        try {
          const repo = await repoPromise;
          const url = new URL(req.url ?? "/", "http://localhost");
          if (req.method === "GET" && url.pathname === "/status") {
            return send(res, 200, { root: repo.root, files: await repo.status() });
          }
          if (req.method === "GET" && url.pathname === "/file") {
            return send(res, 200, await repo.diffSource(url.searchParams.get("path") ?? ""));
          }
          if (req.method === "POST") {
            const body = JSON.parse(await readBody(req));
            switch (url.pathname) {
              case "/save": await repo.save(body.path, body.content); return send(res, 200, { ok: true });
              case "/stage-content": await repo.stageContent(body.path, body.content); return send(res, 200, { ok: true });
              case "/stage": await repo.stageFile(body.path); return send(res, 200, { ok: true });
              case "/unstage": await repo.unstageFile(body.path); return send(res, 200, { ok: true });
              case "/commit": return send(res, 200, { sha: await repo.commit(body.message) });
            }
          }
          send(res, 404, { error: "Route inconnue" });
        } catch (e) {
          send(res, 500, { error: (e as Error).message });
        }
      });
    },
  };
}
