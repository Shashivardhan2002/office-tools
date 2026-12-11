
(() => {
    "use strict";

    const key = "fitPlatformTheme";
    const body = document.body;

    // Restore the saved theme.
    let savedTheme = "light";

    try {
        savedTheme = localStorage.getItem(key) || "light";
    } catch (error) {
        // Continue with the default light theme.
    }

    const initialDark = savedTheme === "dark";

    body.classList.toggle("dark-mode", initialDark);

    const themeToggle = document.getElementById("themeToggle");

    // Update the theme button.
    const updateThemeButton = (dark) => {
        if (!themeToggle) return;

        themeToggle.setAttribute("aria-pressed", String(dark));

        themeToggle.setAttribute(
            "aria-label",
            dark ? "Switch to light mode" : "Switch to dark mode"
        );
    };

    updateThemeButton(initialDark);

    if (themeToggle) {
        themeToggle.addEventListener("click", () => {

            const dark = !body.classList.contains("dark-mode");

            const applyTheme = () => {
                body.classList.toggle("dark-mode", dark);

                try {
                    localStorage.setItem(
                        key,
                        dark ? "dark" : "light"
                    );
                } catch (error) {
                    // Theme still changes even if storage is unavailable.
                }

                updateThemeButton(dark);
            };

            // Animate the theme transition when supported.
            if (typeof document.startViewTransition === "function") {
                document.startViewTransition(applyTheme);
            } else {
                applyTheme();
            }
        });
    }
})();
