import { Router } from "express";
import { requireAuth } from "../middleware/authMiddleware.js";
import { ensureTrustAccess } from "../middleware/trustAccess.js";
import {
  createCollaborator,
  deleteCollaborator,
  listEligibleMembers,
  updateCollaborator,
  viewCollaborators
} from "../services/collaboratorsService.js";

const router = Router();
router.use(requireAuth);

// Resolves the trust, checks access, runs the handler, maps errors to safe messages.
function handler(fn) {
  return async (req, res) => {
    try {
      const trustId = String(req.query?.trustId || req.body?.trustId || "").trim();
      if (!(await ensureTrustAccess(req, res, trustId))) return;
      const data = await fn(trustId, req);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      const status = error?.status || 500;
      const message = error?.status ? error.message : "Something went wrong. Please try again.";
      return res.status(status).json({ success: false, message });
    }
  };
}

router.get("/", handler((trustId) => viewCollaborators(trustId)));
router.get("/eligible-members", handler((trustId) => listEligibleMembers(trustId)));
router.post("/", handler((trustId, req) => createCollaborator(trustId, req.body)));
router.patch("/:id", handler((trustId, req) => updateCollaborator(trustId, { ...req.body, collaboratorId: req.params.id })));
router.delete("/:id", handler((trustId, req) => deleteCollaborator(trustId, req.params.id)));

export default router;
