// Closes a returning visitor's intro before first paint. Loaded render-blocking in the head.
import { browserStorage } from "../shared/storage.mjs";
import { closeIntro, introClosed } from "./intro.mjs";

if (introClosed(browserStorage())) closeIntro(document);
