(() => {
  const nav = document.getElementById("site-nav");
  const toggle = document.getElementById("nav-toggle");
  const links = document.getElementById("nav-links");
  const year = document.getElementById("year");

  if (year) year.textContent = String(new Date().getFullYear());

  const onScroll = () => {
    if (!nav) return;
    nav.classList.toggle("is-scrolled", window.scrollY > 24);
  };
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  if (toggle && links) {
    toggle.addEventListener("click", () => {
      const open = links.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.innerHTML = open ? '<i class="bi bi-x-lg"></i>' : '<i class="bi bi-list"></i>';
    });

    links.querySelectorAll("a").forEach((a) => {
      a.addEventListener("click", () => {
        links.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.innerHTML = '<i class="bi bi-list"></i>';
      });
    });
  }

  /* ---------- Smart Video Playback: Desktop Hover / Sequential vs. Mobile Viewport ---------- */
  const videoCards = Array.from(document.querySelectorAll("#about-videos-showcase .about-video-card"));
  if (videoCards.length) {
    const items = videoCards
      .map((card, index) => ({
        index,
        card,
        video: card.querySelector("video")
      }))
      .filter((item) => Boolean(item.video));

    const mobileQuery = window.matchMedia("(max-width: 720px), (hover: none) and (pointer: coarse)");
    let currentSeqIndex = 0;
    let hoveredIndex = null;
    let visibleRatios = new Map();
    let manualOverrideVideo = null;

    const setActiveCard = (activeIdx) => {
      items.forEach(({ index, card }) => {
        card.classList.toggle("is-active", index === activeIdx);
      });
    };

    const tryPlay = (video) => {
      if (!video) return;
      video.muted = true;
      const promise = video.play();
      if (promise && typeof promise.catch === "function") {
        promise.catch(() => {});
      }
    };

    const playOnly = (targetItem) => {
      items.forEach((item) => {
        if (!item.video) return;
        if (targetItem && item.index === targetItem.index) {
          setActiveCard(item.index);
          if (item.video.paused) {
            tryPlay(item.video);
          }
        } else if (!item.video.paused) {
          item.video.pause();
        }
      });
      if (!targetItem) {
        setActiveCard(null);
      }
    };

    const pickMostVisibleVideo = () => {
      let bestItem = null;
      let bestRatio = 0.25;
      visibleRatios.forEach((ratio, idx) => {
        if (ratio > bestRatio) {
          bestRatio = ratio;
          bestItem = items[idx] || null;
        }
      });
      return bestItem;
    };

    const syncPlaybackMode = () => {
      if (manualOverrideVideo) return;

      if (mobileQuery.matches) {
        playOnly(pickMostVisibleVideo());
      } else if (hoveredIndex !== null) {
        playOnly(items[hoveredIndex] || null);
      } else {
        playOnly(items[currentSeqIndex] || items[0]);
      }
    };

    items.forEach((item) => {
      const { index, card, video } = item;

      video.addEventListener("loadedmetadata", () => {
        syncPlaybackMode();
      });

      video.addEventListener("ended", () => {
        if (manualOverrideVideo === video) {
          manualOverrideVideo = null;
        }
        if (mobileQuery.matches) {
          video.currentTime = 0;
          syncPlaybackMode();
        } else if (hoveredIndex === null) {
          currentSeqIndex = (index + 1) % items.length;
          video.currentTime = 0;
          syncPlaybackMode();
        } else {
          video.currentTime = 0;
          tryPlay(video);
        }
      });

      card.addEventListener("mouseenter", () => {
        if (mobileQuery.matches) return;
        manualOverrideVideo = null;
        hoveredIndex = index;
        syncPlaybackMode();
      });

      card.addEventListener("mouseleave", () => {
        if (mobileQuery.matches) return;
        if (hoveredIndex === index) {
          hoveredIndex = null;
          syncPlaybackMode();
        }
      });

      video.addEventListener("play", () => {
        items.forEach((other) => {
          if (other.video && other.video !== video && !other.video.paused) {
            other.video.pause();
          }
        });
        setActiveCard(index);
      });

      video.addEventListener("pause", () => {
        if (!video.ended && hoveredIndex !== index) {
          manualOverrideVideo = video;
        }
      });
    });

    if ("IntersectionObserver" in window) {
      const vidObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            const idx = Number(entry.target.dataset.videoIndex);
            if (Number.isNaN(idx)) return;
            visibleRatios.set(idx, entry.isIntersecting ? entry.intersectionRatio : 0);
          });
          if (mobileQuery.matches) {
            manualOverrideVideo = null;
            syncPlaybackMode();
          }
        },
        { threshold: [0, 0.25, 0.5, 0.75] }
      );

      items.forEach(({ card }) => vidObserver.observe(card));
    }

    if (typeof mobileQuery.addEventListener === "function") {
      mobileQuery.addEventListener("change", () => {
        manualOverrideVideo = null;
        syncPlaybackMode();
      });
    }

    window.addEventListener("load", syncPlaybackMode, { once: true });
    syncPlaybackMode();
  }

  /* ---------- Reveal on scroll ---------- */
  const reveals = document.querySelectorAll(".reveal");
  if (reveals.length && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14, rootMargin: "0px 0px -40px 0px" }
    );
    reveals.forEach((el, i) => {
      el.style.transitionDelay = `${Math.min(i % 4, 3) * 0.08}s`;
      io.observe(el);
    });
  } else {
    reveals.forEach((el) => el.classList.add("is-visible"));
  }

  /* ---------- Automatic random shuffle for the 4 doctor cards ---------- */
  const doctorsGrid = document.querySelector(".doctors-grid");
  if (doctorsGrid) {
    const getCards = () => Array.from(doctorsGrid.querySelectorAll(".doctor-tile"));
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let isPaused = false;
    let isAnimating = false;

    const getShuffledOrder = (cards) => {
      const shuffled = [...cards];
      let attempts = 0;
      do {
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        attempts++;
      } while (
        attempts < 6 &&
        shuffled.every((card, index) => card === cards[index])
      );
      return shuffled;
    };

    const isInViewport = (el) => {
      const rect = el.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < window.innerHeight;
    };

    const shuffleDoctors = (animate = true) => {
      const cards = getCards();
      if (cards.length < 2 || isAnimating) return;

      const nextOrder = getShuffledOrder(cards);

      if (!animate || prefersReducedMotion || !isInViewport(doctorsGrid)) {
        nextOrder.forEach((card) => doctorsGrid.appendChild(card));
        return;
      }

      isAnimating = true;

      const firstRects = new Map();
      cards.forEach((card) => {
        card.classList.add("is-visible");
        card.style.transitionDelay = "0s";
        firstRects.set(card, card.getBoundingClientRect());
      });

      nextOrder.forEach((card) => doctorsGrid.appendChild(card));

      nextOrder.forEach((card) => {
        const first = firstRects.get(card);
        const last = card.getBoundingClientRect();
        const dx = first.left - last.left;
        const dy = first.top - last.top;

        card.style.transition = "none";
        card.style.transform = `translate(${dx}px, ${dy}px)`;
      });

      doctorsGrid.getBoundingClientRect();

      requestAnimationFrame(() => {
        nextOrder.forEach((card) => {
          card.style.transition = "transform 0.75s cubic-bezier(0.22, 1, 0.36, 1)";
          card.style.transform = "";
        });

        window.setTimeout(() => {
          nextOrder.forEach((card) => {
            card.style.transition = "";
            card.style.transform = "";
          });
          isAnimating = false;
        }, 780);
      });
    };

    shuffleDoctors(false);

    doctorsGrid.addEventListener("mouseenter", () => { isPaused = true; });
    doctorsGrid.addEventListener("mouseleave", () => { isPaused = false; });
    doctorsGrid.addEventListener("focusin", () => { isPaused = true; });
    doctorsGrid.addEventListener("focusout", () => { isPaused = false; });

    window.setInterval(() => {
      if (!isPaused && !document.hidden) {
        shuffleDoctors(true);
      }
    }, 7000);
  }

  /* ---------- Pre-select preferred surgeon from ?doctor= URL param ---------- */
  const form = document.getElementById("contact-form");
  if (form) {
    const params = new URLSearchParams(window.location.search);
    const requestedDoctor = params.get("doctor");
    const doctorSelect = form.querySelector('select[name="doctor"]');
    if (requestedDoctor && doctorSelect) {
      const match = Array.from(doctorSelect.options).find(
        (opt) => opt.text.trim().toLowerCase() === requestedDoctor.trim().toLowerCase()
      );
      if (match) {
        doctorSelect.value = match.value;
      }
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      alert("Thank you. Your enquiry has been noted. Please update the form handler / WhatsApp number when contact details are ready.");
      form.reset();
    });
  }
})();