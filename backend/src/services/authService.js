import bcrypt from "bcryptjs";
import { supabase } from "../config/supabaseClient.js";

const usersTable = process.env.USERS_TABLE || "users";
const emailColumn = process.env.USERS_EMAIL_COLUMN || "email";
const passwordColumn = process.env.USERS_PASSWORD_COLUMN || "password";

export async function changePasswordByEmail(email, newPassword) {
  const hashedPassword = await bcrypt.hash(newPassword, 10);

  const { data, error } = await supabase
    .from(usersTable)
    .update({ [passwordColumn]: hashedPassword })
    .eq(emailColumn, email)
    .select("id")
    .limit(1);

  if (error) {
    throw new Error(error.message);
  }

  if (!data || data.length === 0) {
    throw new Error("User not found for provided email");
  }

  return true;
}
