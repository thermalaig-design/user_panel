import { Router } from "express";
import {
  createFamilyMember,
  createMember,
  fetchMemberProfile,
  fetchMemberProfileList,
  fetchMembersDirectory,
  fetchRegisteredMembersDirectory,
  searchMembersByMobile,
  deleteRegisteredMember,
  registerExistingMember,
  updateMemberProfile,
  updateRegisteredMember
} from "../controllers/memberProfileController.js";

const router = Router();

router.get("/", fetchMemberProfile);
router.get("/list", fetchMemberProfileList);
router.get("/members-directory", fetchMembersDirectory);
router.get("/directory", fetchRegisteredMembersDirectory);
router.get("/search-by-mobile", searchMembersByMobile);
router.post("/create-member", createMember);
router.put("/registered/:regId", updateRegisteredMember);
router.delete("/registered/:regId", deleteRegisteredMember);
router.post("/register-existing", registerExistingMember);
router.post("/family", createFamilyMember);
router.put("/:memberId", updateMemberProfile);

export default router;
