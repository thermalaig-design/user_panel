import { Router } from "express";
import {
  createFamilyMember,
  createMember,
  createMemberFull,
  fetchMemberProfile,
  fetchMemberProfileList,
  fetchMembersDirectory,
  fetchMembersFullDetailsByTrustId,
  fetchRegisteredMembersDirectory,
  searchMembersByMobile,
  deleteRegisteredMember,
  registerExistingMember,
  updateMemberProfile,
  updateRegisteredMember
} from "../controllers/memberProfileController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();
router.use(requireAuth);

router.get("/", fetchMemberProfile);
router.get("/list", fetchMemberProfileList);
router.get("/members-directory", fetchMembersDirectory);
router.get("/directory", fetchRegisteredMembersDirectory);
router.get("/search-by-mobile", searchMembersByMobile);
router.get("/get_members_full_details_by_trust_id", fetchMembersFullDetailsByTrustId);
router.post("/create-member", createMember);
router.post("/create-full", createMemberFull);
router.put("/registered/:regId", updateRegisteredMember);
router.delete("/registered/:regId", deleteRegisteredMember);
router.post("/register-existing", registerExistingMember);
router.post("/family", createFamilyMember);
router.put("/:memberId", updateMemberProfile);

export default router;
