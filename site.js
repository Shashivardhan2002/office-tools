
(() => {
    "use strict";

    const key = "fitPlatformTheme";
    const body = document.body;

    // Restore the theme selected on the home page.
    let savedTheme = "light";

    try {
        savedTheme = localStorage.getItem(key) || "light";
    } catch (error) {}

    const initialDark = savedTheme === "dark";

    body.classList.toggle("dark-mode", initialDark);

    const themeToggle = document.getElementById("themeToggle");

    if (themeToggle) {
        themeToggle.setAttribute(
            "aria-pressed",
            String(initialDark)
        );

        themeToggle.setAttribute(
            "aria-label",
            initialDark
                ? "Switch to light mode"
                : "Switch to dark mode"
        );

        themeToggle.addEventListener("click", () => {
            const dark = !body.classList.contains("dark-mode");

            const applyTheme = () => {
                body.classList.toggle("dark-mode", dark);

                try {
                    localStorage.setItem(
                        key,
                        dark ? "dark" : "light"
                    );
                } catch (error) {}
            };

            if (document.startViewTransition) {
                document.startViewTransition(applyTheme);
            } else {
                applyTheme();
            }

            themeToggle.setAttribute(
                "aria-pressed",
                String(dark)
            );

            themeToggle.setAttribute(
                "aria-label",
                dark
                    ? "Switch to light mode"
                    : "Switch to dark mode"
            );
        });
    }
})();
