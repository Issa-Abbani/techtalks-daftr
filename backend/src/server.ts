import "dotenv/config";
import app from "./app.js";
import { adminOpenForTesting } from "./middleware/admin.middleware.js";


const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  if (adminOpenForTesting()) {
    console.warn(
      "WARNING: ADMIN_OPEN_FOR_TESTING=true. Every signed-in user can open the God dashboard,\n" +
        "see every applicant's phone number and approve or suspend any business.\n" +
        "Turn it off and add the real admin to platform_admin before real businesses sign up.",
    );
  }
});