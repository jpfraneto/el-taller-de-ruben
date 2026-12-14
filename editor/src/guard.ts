// Imported first by every entry point, so the network guard is in place before any library can keep a reference
// to the real fetch.
import { installNetworkGuard } from "./privacy";
installNetworkGuard();
