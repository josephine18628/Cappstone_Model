// The Code tab's Actions, Issues, Pull requests and Security sections (lib/github-work.js), as the person.
//   GET  ?kind=runs[&branch=&status=] | run&id= | checks&ref= | deployments | issues[&state=] | issue&number= |
//        pulls[&state=] | pull&number= | security
//   POST { action, … }: rerun_failed | rerun_all | cancel (run) | dispatch (workflow, ref, inputs) |
//        create_issue | update_issue | comment | create_pull | review | merge | create_branch
// Reading follows the repository's read access (supervisors included); everything else needs a teammate with
// GitHub connected. Security alerts are for teammates only.
import { json, readJson } from "../../../../../lib/auth.js";
import { projectRepo, need, repoError } from "../../../../../lib/project-repo.js";
import {
  workflows, workflowRuns, workflowRun, rerunRun, cancelRun, dispatchWorkflow, commitChecks, deployments, listIssues, getIssue, createIssue, updateIssue,
  commentOn, listPulls, getPull, createPull, mergePull, reviewPull, createBranch, securityAlerts, codespaceUrl,
  repoDetails, collaborators, invitations, cancelInvitation, addCollaborator, updateRepo,
} from "../../../../../lib/github-work.js";

const int = (v) => (/^\d{1,12}$/.test(String(v || "")) ? Number(v) : null);

export async function onRequestGet({ request, env, data, params }) {
  const q = new URL(request.url).searchParams;
  const kind = q.get("kind");
  try {
    const base = await projectRepo(env, params.id, data.user);
    // The repository's settings (owner only): details, collaborators and pending invitations
    if (kind === "settings") {
      const ctx = need(base, "manage");
      const [details, people, pending] = await Promise.all([
        repoDetails(ctx.token, ctx.repo.fullName),
        collaborators(ctx.token, ctx.repo.fullName),
        invitations(ctx.token, ctx.repo.fullName).catch(() => []),
      ]);
      return json({ details, collaborators: people, invitations: pending });
    }
    if (kind === "security") {
      const ctx = need(base, "write");
      return json(await securityAlerts(ctx.token, ctx.repo.fullName));
    }
    const ctx = need(base, "read");
    const t = ctx.readToken, repo = ctx.repo.fullName;
    switch (kind) {
      case "runs": {
        const [runs, flows] = await Promise.all([workflowRuns(t, repo, { branch: q.get("branch") || undefined, status: q.get("status") || undefined, limit: 20 }), workflows(t, repo).catch(() => [])]);
        return json({ ...runs, workflows: flows, codespace: codespaceUrl(repo, ctx.repo.defaultBranch) });
      }
      case "run": {
        if (!int(q.get("id"))) return json({ error: "Which run?" }, 400);
        return json(await workflowRun(t, repo, int(q.get("id")), { logs: true, logLines: 150 }));
      }
      case "checks": return json(await commitChecks(t, repo, q.get("ref") || ctx.repo.defaultBranch));
      case "deployments": return json({ deployments: await deployments(t, repo) });
      case "issues": return json({ issues: await listIssues(t, repo, { state: ["open", "closed", "all"].includes(q.get("state")) ? q.get("state") : "open", limit: 30 }) });
      case "issue": {
        if (!int(q.get("number"))) return json({ error: "Which issue?" }, 400);
        return json(await getIssue(t, repo, int(q.get("number"))));
      }
      case "pulls": return json({ pullRequests: await listPulls(t, repo, { state: ["open", "closed", "all"].includes(q.get("state")) ? q.get("state") : "open", limit: 30 }) });
      case "pull": {
        if (!int(q.get("number"))) return json({ error: "Which pull request?" }, 400);
        return json(await getPull(t, repo, int(q.get("number")), { patches: true }));
      }
      default: return json({ error: "Unknown section." }, 400);
    }
  } catch (err) {
    if (err.status === 409) return json({ runs: [], issues: [], pullRequests: [], total: 0 }); // an empty repository
    return repoError(err, json);
  }
}

export async function onRequestPost({ request, env, data, params }) {
  const b = (await readJson(request)) || {};
  try {
    // Repository settings are the project owner's
    if (["update_details", "add_collaborator", "cancel_invitation"].includes(b.action)) {
      const ctx = need(await projectRepo(env, params.id, data.user), "manage");
      if (b.action === "update_details") {
        return json(await updateRepo(ctx.token, ctx.repo.fullName, {
          description: b.description !== undefined ? String(b.description) : undefined,
          homepage: b.homepage !== undefined ? String(b.homepage).trim() : undefined,
          topics: Array.isArray(b.topics) ? b.topics.slice(0, 20) : undefined,
        }));
      }
      if (b.action === "cancel_invitation") {
        if (!int(b.id)) return json({ error: "Which invitation?" }, 400);
        return json(await cancelInvitation(ctx.token, ctx.repo.fullName, int(b.id)));
      }
      return json(await addCollaborator(ctx.token, ctx.repo.fullName, String(b.username || "").trim().replace(/^@/, ""), b.permission), 201);
    }
    const ctx = need(await projectRepo(env, params.id, data.user), "write");
    const t = ctx.token, repo = ctx.repo.fullName;
    const text = (v, max) => String(v ?? "").trim().slice(0, max);
    switch (b.action) {
      case "rerun_failed": case "rerun_all": case "cancel": {
        if (!int(b.run)) return json({ error: "Which run?" }, 400);
        return json(b.action === "cancel" ? await cancelRun(t, repo, int(b.run)) : await rerunRun(t, repo, int(b.run), { failedOnly: b.action === "rerun_failed" }));
      }
      case "dispatch": {
        if (!b.workflow) return json({ error: "Which workflow?" }, 400);
        const inputs = b.inputs && typeof b.inputs === "object" ? Object.fromEntries(Object.entries(b.inputs).slice(0, 10).map(([k, v]) => [String(k).slice(0, 100), String(v).slice(0, 1000)])) : undefined;
        return json(await dispatchWorkflow(t, repo, String(b.workflow), { ref: text(b.ref, 200) || ctx.repo.defaultBranch, inputs }));
      }
      case "create_issue": {
        if (!text(b.title, 250)) return json({ error: "Give the issue a title." }, 400);
        return json(await createIssue(t, repo, { title: text(b.title, 250), body: text(b.body, 60000) || undefined }), 201);
      }
      case "update_issue": {
        if (!int(b.number)) return json({ error: "Which issue?" }, 400);
        const state = ["open", "closed"].includes(b.state) ? b.state : undefined;
        const reason = ["completed", "not_planned", "reopened"].includes(b.reason) ? b.reason : undefined;
        return json(await updateIssue(t, repo, int(b.number), { state, state_reason: reason, title: b.title !== undefined ? text(b.title, 250) : undefined }));
      }
      case "comment": {
        if (!int(b.number) || !text(b.body, 60000)) return json({ error: "Write a comment." }, 400);
        return json(await commentOn(t, repo, int(b.number), text(b.body, 60000)), 201);
      }
      case "create_pull": {
        if (!text(b.title, 250) || !text(b.head, 200)) return json({ error: "Give a title and the branch with the changes." }, 400);
        return json(await createPull(t, repo, { title: text(b.title, 250), body: text(b.body, 60000) || undefined, head: text(b.head, 200), base: text(b.base, 200) || ctx.repo.defaultBranch, draft: Boolean(b.draft) }), 201);
      }
      case "review": {
        if (!int(b.number) || !["APPROVE", "REQUEST_CHANGES", "COMMENT"].includes(b.event)) return json({ error: "Choose approve, request changes or comment." }, 400);
        if (b.event !== "APPROVE" && !text(b.body, 60000)) return json({ error: "Say what needs changing." }, 400);
        return json(await reviewPull(t, repo, int(b.number), { event: b.event, body: text(b.body, 60000) || undefined }));
      }
      case "merge": {
        if (!int(b.number)) return json({ error: "Which pull request?" }, 400);
        return json(await mergePull(t, repo, int(b.number), { method: ["squash", "merge", "rebase"].includes(b.method) ? b.method : "squash" }));
      }
      case "create_branch": return json(await createBranch(t, repo, { name: b.name, from: text(b.from, 200) || ctx.repo.defaultBranch }), 201);
      default: return json({ error: "Unknown action." }, 400);
    }
  } catch (err) {
    return repoError(err, json);
  }
}
