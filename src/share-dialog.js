// "Share your stand" dialog: optional stand name, copyable link, native share.
// The name travels in the link as ?name= and is shown over the preview.

const SITE_TITLE = "Vågen configurator (test) | IYOZ";
const MAX_NAME = 40;

const configurator = document.querySelector("ori-configurator");
const nameLabel = document.getElementById("sname");
const overlay = document.getElementById("ov");
const nameInput = document.getElementById("ov-name");
const linkInput = document.getElementById("ov-link");
const message = document.getElementById("ov-msg");
const shareButton = document.getElementById("ov-share");

// Plain text only: no angle brackets or control characters.
const clean = (v) => v.replace(/[<>]/g, "").replace(/\p{Cc}/gu, "").trim().slice(0, MAX_NAME);

let name = clean(new URLSearchParams(location.search).get("name") || "");

const showName = () => {
  nameLabel.textContent = name;
  document.title = name ? `${name} | IYOZ` : SITE_TITLE;
};

const link = () => {
  const u = new URL(configurator.shareLink());
  if (name) u.searchParams.set("name", name);
  return u.toString();
};

const open = () => {
  linkInput.value = link();
  message.textContent = "";
  overlay.hidden = false;
  nameInput.focus();
};
const close = () => (overlay.hidden = true);

showName();
nameInput.value = name;

document.getElementById("share-open").addEventListener("click", open);
document.getElementById("ov-x").addEventListener("click", close);
overlay.addEventListener("click", (e) => {
  if (e.target === overlay) close();
});
addEventListener("keydown", (e) => {
  if (e.key === "Escape") close();
});

nameInput.addEventListener("input", () => {
  name = clean(nameInput.value);
  showName();
  linkInput.value = link();
  message.textContent = "";
});

document.getElementById("ov-copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(linkInput.value);
    message.textContent = "Link copied";
  } catch {
    // Older browsers, or no clipboard permission.
    linkInput.select();
    try {
      document.execCommand("copy");
      message.textContent = "Link copied";
    } catch {
      message.textContent = "Press and hold the link to copy it";
    }
  }
});

if (navigator.share) {
  shareButton.hidden = false;
  shareButton.addEventListener("click", () =>
    navigator.share({ title: name || "My Vågen stand", url: linkInput.value }).catch(() => {}),
  );
}
