import { track } from "./track";

track(process.argv.includes("--automatic")).catch(error => {
  console.error("Performance update failed:",error instanceof Error ? error.message : "Unknown error");
  process.exitCode=1;
});
