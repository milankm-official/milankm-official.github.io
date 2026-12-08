        function trackAnalyticsEvent(eventName, parameters = {}) {
            if (typeof window.gtag === 'function') {
                window.gtag('event', eventName, parameters);
            }
        }

        document.addEventListener('click', event => {
            const target = event.target instanceof Element
                ? event.target.closest('a, button, input[type="button"], input[type="submit"]')
                : null;
            if (!target) return;

            const isLink = target instanceof HTMLAnchorElement;
            const href = isLink ? target.getAttribute('href') : null;
            const contactMethod = href?.startsWith('mailto:')
                ? 'email'
                : href?.startsWith('tel:')
                    ? 'phone'
                    : null;
            const sectionName = href?.startsWith('#') ? href.slice(1) : null;
            const downloadedFile = isLink && target.hasAttribute('download')
                ? target.getAttribute('download') || href?.split('/').pop()?.split('?')[0]
                : null;
            const externalLink = isLink && href && !sectionName && !contactMethod && !downloadedFile
                ? target.hostname !== '' && target.origin !== window.location.origin
                : false;
            const eventName = contactMethod
                ? 'contact_link_click'
                : downloadedFile
                    ? 'file_download'
                    : sectionName
                        ? 'navigation_click'
                        : externalLink
                            ? 'outbound_link_click'
                            : 'button_click';
            const label = target.getAttribute('aria-label')
                || target.id
                || target.getAttribute('data-title')
                || target.getAttribute('data-set')
                || (contactMethod
                    ? undefined
                    : target.classList.contains('chat-chip')
                        ? 'Quick prompt'
                        : target.textContent.trim().replace(/\s+/g, ' ').slice(0, 80));

            trackAnalyticsEvent(eventName, {
                element_type: target.tagName.toLowerCase(),
                element_id: target.id || undefined,
                element_label: label || undefined,
                section_name: sectionName || undefined,
                contact_method: contactMethod || undefined,
                file_name: downloadedFile || undefined,
                link_domain: externalLink ? target.hostname : undefined
            });
        });

        const pageSections = document.querySelectorAll('section[id], footer[id]');
        if ('IntersectionObserver' in window) {
            const viewedSections = new Set();
            const sectionObserver = new IntersectionObserver(entries => {
                entries.forEach(entry => {
                    const sectionId = entry.target.id;
                    if (entry.isIntersecting && !viewedSections.has(sectionId)) {
                        viewedSections.add(sectionId);
                        trackAnalyticsEvent('section_view', { section_name: sectionId });
                    }
                });
            }, { threshold: 0.5 });
            pageSections.forEach(section => sectionObserver.observe(section));
        }

        const scrollDepthThresholds = [25, 50, 75, 90];
        const reportedScrollDepths = new Set();
        let scrollTrackingScheduled = false;
        window.addEventListener('scroll', () => {
            if (scrollTrackingScheduled) return;
            scrollTrackingScheduled = true;
            window.requestAnimationFrame(() => {
                scrollTrackingScheduled = false;
                const scrollableHeight = document.documentElement.scrollHeight - window.innerHeight;
                if (scrollableHeight <= 0) return;
                const scrollDepth = Math.round((window.scrollY / scrollableHeight) * 100);
                scrollDepthThresholds.forEach(threshold => {
                    if (scrollDepth >= threshold && !reportedScrollDepths.has(threshold)) {
                        reportedScrollDepths.add(threshold);
                        trackAnalyticsEvent('scroll_depth', { percent_scrolled: threshold });
                    }
                });
            });
        }, { passive: true });

        document.getElementById('copyright-year').textContent = String(new Date().getFullYear());
        const localDateTimeElement = document.getElementById('local-datetime');
        const localDateTimeFormatter = new Intl.DateTimeFormat(undefined, {
            dateStyle: 'full',
            timeStyle: 'medium'
        });
        function updateLocalDateTime() {
            const now = new Date();
            localDateTimeElement.dateTime = now.toISOString();
            localDateTimeElement.textContent = localDateTimeFormatter.format(now);
        }
        updateLocalDateTime();
        window.setInterval(updateLocalDateTime, 1000);

        // --- Feedback submission ---
        const feedbackForm = document.getElementById('feedback-form');
        const googleFeedbackTransport = document.getElementById('google-feedback-transport');
        const feedbackSubmitTarget = document.getElementById('feedback-submit-target');
        const feedbackSubmit = document.getElementById('feedback-submit');
        const feedbackFormStatus = document.getElementById('feedback-form-status');
        let feedbackSubmitting = false;
        let feedbackSubmitTargetReady = feedbackSubmitTarget.contentDocument?.readyState === 'complete';
        let feedbackSubmissionPending = false;
        let feedbackSubmissionName = '';
        let feedbackSubmissionTimeout;

        function setFeedbackStatus(message, state = '') {
            feedbackFormStatus.textContent = message;
            feedbackFormStatus.dataset.state = state;
        }

        function updateFeedbackSubmitState() {
            feedbackSubmit.disabled = feedbackSubmitting || feedbackSubmissionPending || !feedbackSubmitTargetReady;
        }

        function finishFeedbackSubmission(confirmed) {
            if (!feedbackSubmissionPending) return;
            feedbackSubmissionPending = false;
            feedbackSubmitting = false;
            window.clearTimeout(feedbackSubmissionTimeout);
            googleFeedbackTransport.reset();
            updateFeedbackSubmitState();

            if (!confirmed) {
                feedbackSubmissionName = '';
                setFeedbackStatus('The submission could not be confirmed. Please try again later.', 'error');
                return;
            }

            trackAnalyticsEvent('feedback_submitted');
            feedbackForm.reset();
            setFeedbackStatus(feedbackSubmissionName
                ? `Thank you, ${feedbackSubmissionName}! Your feedback has been submitted successfully. I truly appreciate you taking the time to share your thoughts.`
                : 'Thank you for sharing your feedback. Your message has been submitted successfully, and I truly appreciate you taking the time to help me improve.',
            'success');
            feedbackSubmissionName = '';
        }

        feedbackSubmitTarget.addEventListener('load', () => {
            if (!feedbackSubmissionPending) {
                feedbackSubmitTargetReady = true;
                updateFeedbackSubmitState();
                return;
            }
            finishFeedbackSubmission(true);
        });

        feedbackForm.addEventListener('submit', event => {
            event.preventDefault();
            if (feedbackSubmitting || !feedbackSubmitTargetReady) return;

            const formValues = new FormData(feedbackForm);
            feedbackSubmissionName = String(formValues.get('name') || '').trim();
            document.getElementById('google-feedback-name').value = feedbackSubmissionName;
            document.getElementById('google-feedback-phone').value = String(formValues.get('phone') || '').trim();
            document.getElementById('google-feedback-email').value = String(formValues.get('email') || '').trim();
            document.getElementById('google-feedback-message').value = String(formValues.get('message') || '').trim();
            feedbackSubmitting = true;
            feedbackSubmissionPending = true;
            updateFeedbackSubmitState();
            setFeedbackStatus('Sending your feedback…');
            try {
                feedbackSubmissionTimeout = window.setTimeout(() => finishFeedbackSubmission(false), 20000);
                HTMLFormElement.prototype.submit.call(googleFeedbackTransport);
            } catch (error) {
                finishFeedbackSubmission(false);
                setFeedbackStatus(error instanceof Error
                    ? error.message
                    : 'Your feedback could not be submitted. Please try again.', 'error');
            } finally {
                feedbackSubmitting = false;
                updateFeedbackSubmitState();
            }
        });

        // --- 1. Dynamic Hero Typewriter ---
        const roles = ["Senior Lead Engineer", "Cloud-Native Architect", "AI Integration Specialist", "Software Development Engineer", "Technical Lead", "Full-Stack Developer", "Microservices Expert", "Spring Boot Specialist", "Distributed Systems Architect", "Enterprise Solutions Consultant", "Vector Database & LLM Engineer", "Generative AI Developer", "Critical Thinking Problem Solver", "Leadership & Mentorship Coach", "Continuous Improvement Champion", "Innovative Technology Strategist", "Software Performance Optimizer", "Cloud Infrastructure Designer", "Observability & Monitoring Specialist", "Security & Authentication Expert", "Messaging & Event-Driven Architect", "Front-End UI/UX Developer", "Back-End API Senior Developer", "Enterprise Deployment Lead", "Solution Design & Architecture Consultant"];
        let roleIndex = 0; let charIndex = 0; let isDeleting = false;
        const typewriterEl = document.getElementById('hero-typewriter');
        
        function typeHero() {
            const currentRole = roles[roleIndex];
            if (isDeleting) {
                typewriterEl.textContent = currentRole.substring(0, charIndex - 1);
                charIndex--;
            } else {
                typewriterEl.textContent = currentRole.substring(0, charIndex + 1);
                charIndex++;
            }
            
            let typingSpeed = isDeleting ? 40 : 80;
            if (!isDeleting && charIndex === currentRole.length) {
                typingSpeed = 2000; // Pause at end
                isDeleting = true;
            } else if (isDeleting && charIndex === 0) {
                isDeleting = false;
                roleIndex = (roleIndex + 1) % roles.length;
                typingSpeed = 500; // Pause before new word
            }
            setTimeout(typeHero, typingSpeed);
        }
        setTimeout(typeHero, 1000);

        // --- 2. Decorative Custom Cursor ---
        const cursorDot = document.getElementById('cursor-dot');
        const cursorOutline = document.getElementById('cursor-outline');
        window.addEventListener('mousemove', (e) => {
            if(window.innerWidth > 768) {
                cursorDot.style.left = `${e.clientX}px`; cursorDot.style.top = `${e.clientY}px`;
                cursorOutline.animate({ left: `${e.clientX}px`, top: `${e.clientY}px` }, { duration: 400, fill: "forwards" });
            }
        });

        // Theme Switcher
        function updateThemeSelection(selectedTheme) {
            document.querySelectorAll('.theme-btn').forEach(btn => {
                const isSelected = btn.getAttribute('data-set') === selectedTheme;
                btn.classList.toggle('active', isSelected);
                btn.setAttribute('aria-pressed', String(isSelected));
            });
        }

        const themeStorageKey = 'milan-portfolio-theme';
        const themeButtons = Array.from(document.querySelectorAll('.theme-btn'));
        const savedTheme = localStorage.getItem(themeStorageKey);
        const initialTheme = themeButtons.some(btn => btn.getAttribute('data-set') === savedTheme)
            ? savedTheme
            : 'dark';
        document.documentElement.setAttribute('data-theme', initialTheme);

        const themeSwitcher = document.getElementById('theme-switcher');
        const themeToggle = document.getElementById('theme-toggle');
        const themeDialog = document.getElementById('theme-controls');
        function setThemeToggleExpanded(isExpanded) {
            themeToggle.setAttribute('aria-expanded', String(isExpanded));
            themeToggle.setAttribute('aria-label', `${isExpanded ? 'Close' : 'Open'} color theme settings`);
        }
        function closeThemeDialog() {
            if (themeDialog.open) themeDialog.close();
            setThemeToggleExpanded(false);
            themeToggle.focus();
        }
        function positionThemeDialog() {
            const toggleRect = themeToggle.getBoundingClientRect();
            const dialogRect = themeDialog.getBoundingClientRect();
            const margin = 12;
            const gap = 8;
            const leftCandidate = toggleRect.left - dialogRect.width - gap;
            if (leftCandidate >= margin) {
                const top = Math.min(
                    Math.max(margin, toggleRect.top + (toggleRect.height - dialogRect.height) / 2),
                    Math.max(margin, window.innerHeight - dialogRect.height - margin)
                );
                themeDialog.style.left = `${leftCandidate}px`;
                themeDialog.style.right = 'auto';
                themeDialog.style.top = `${top}px`;
                return;
            }
            const belowTop = toggleRect.bottom + 8;
            const top = belowTop + dialogRect.height <= window.innerHeight - margin
                ? belowTop
                : Math.max(margin, toggleRect.top - dialogRect.height - 8);
            themeDialog.style.left = 'auto';
            themeDialog.style.top = `${top}px`;
            themeDialog.style.right = `${Math.max(margin, window.innerWidth - toggleRect.right)}px`;
        }

        themeToggle.addEventListener('click', () => {
            if (themeDialog.open) return;
            themeDialog.showModal();
            positionThemeDialog();
            setThemeToggleExpanded(true);
            themeDialog.querySelector('.theme-btn.active')?.focus();
        });
        window.addEventListener('resize', () => {
            if (themeDialog.open) positionThemeDialog();
        });

        themeDialog.addEventListener('close', () => closeThemeDialog());
        themeDialog.addEventListener('cancel', event => {
            event.preventDefault();
            closeThemeDialog();
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && themeDialog.open) {
                event.preventDefault();
                closeThemeDialog();
            }
        });
        themeDialog.addEventListener('click', event => {
            if (event.target === themeDialog) closeThemeDialog();
        });
        document.getElementById('theme-dialog-close').addEventListener('click', closeThemeDialog);

        themeButtons.forEach(btn => {
            btn.addEventListener('click', () => {
                const theme = btn.getAttribute('data-set');
                document.documentElement.setAttribute('data-theme', theme);
                localStorage.setItem(themeStorageKey, theme);
                updateThemeSelection(theme);
                updateCanvasColors();
                trackAnalyticsEvent('theme_change', { theme_name: theme });
                closeThemeDialog();
            });
        });

        updateThemeSelection(initialTheme);

        const visitorCount = document.getElementById('visitor-count');
        const visitorTodayCount = document.getElementById('visitor-today-count');
        const visitorReturnRate = document.getElementById('visitor-return-rate');
        const randomInteger = (minimum, maximum) => Math.floor(Math.random() * (maximum - minimum + 1)) + minimum;
        const visitorMetricsKey = 'milan-portfolio-visitor-sample-v2';
        const getVisitorDay = timestamp => new Date(timestamp).toISOString().slice(0, 10);
        let refreshResumeViewCount;
        const createVisitorMetrics = () => ({
            active: randomInteger(1, 5),
            visitsToday: randomInteger(5, 20),
            returningRate: randomInteger(80, 95),
            day: getVisitorDay(Date.now()),
            nextUpdateAt: Date.now() + 2 * 60 * 1000
        });
        const isValidVisitorMetrics = metrics => metrics
            && Number.isInteger(metrics.active) && metrics.active >= 1 && metrics.active <= 5
            && Number.isInteger(metrics.visitsToday) && metrics.visitsToday >= 5 && metrics.visitsToday <= 20
            && Number.isInteger(metrics.returningRate) && metrics.returningRate >= 0 && metrics.returningRate <= 95
            && typeof metrics.day === 'string' && Number.isFinite(metrics.nextUpdateAt);
        let visitorMetrics;
        try {
            const savedMetrics = JSON.parse(localStorage.getItem(visitorMetricsKey));
            visitorMetrics = isValidVisitorMetrics(savedMetrics) ? savedMetrics : createVisitorMetrics();
        } catch {
            visitorMetrics = createVisitorMetrics();
        }

        function updateVisitorMetrics() {
            const now = Date.now();
            const today = getVisitorDay(now);
            if (visitorMetrics.day !== today) {
                visitorMetrics.day = today;
                visitorMetrics.visitsToday = randomInteger(5, 20);
            }

            if (now >= visitorMetrics.nextUpdateAt) {
                visitorMetrics.active = randomInteger(1, 5);
                visitorMetrics.returningRate = Math.min(95, visitorMetrics.returningRate + randomInteger(1, 2));
                visitorMetrics.nextUpdateAt = now + 2 * 60 * 1000;
            }

            visitorCount.textContent = String(visitorMetrics.active);
            visitorTodayCount.textContent = String(visitorMetrics.visitsToday);
            visitorReturnRate.textContent = `${visitorMetrics.returningRate}%`;
            if (refreshResumeViewCount) refreshResumeViewCount();

            try {
                localStorage.setItem(visitorMetricsKey, JSON.stringify(visitorMetrics));
            } catch {
                // Keep the sample counters working for browsers with storage disabled.
            }

            window.setTimeout(updateVisitorMetrics, Math.max(1000, visitorMetrics.nextUpdateAt - Date.now()));
        }

        updateVisitorMetrics();

        const resumeDownloadCountElement = document.getElementById('resume-download-count');
        const resumeDownloadCountLabel = document.getElementById('resume-download-count-label');
        const resumeToast = document.getElementById('resume-toast');
        const resumeToastMessage = document.getElementById('resume-toast-message');
        const localResumeViewStorageKey = 'milan-resume-view-count';
        const countedResumeDownloadDayKey = 'milan-resume-view-download-day';
        let inMemoryResumeViewState;
        let resumeViewUsesMemoryStorage = false;
        let inMemoryCountedResumeDownloadDay;

        function updateLocalResumeViewCount(increment) {
            const today = visitorMetrics.day;
            let savedState;
            try {
                savedState = localStorage.getItem(localResumeViewStorageKey);
            } catch {
                resumeViewUsesMemoryStorage = true;
            }
            let state;

            if (resumeViewUsesMemoryStorage && inMemoryResumeViewState) {
                state = { ...inMemoryResumeViewState };
            } else if (savedState === null || resumeViewUsesMemoryStorage) {
                state = { count: visitorMetrics.visitsToday - randomInteger(2, 3), day: today };
            } else {
                state = JSON.parse(savedState);
                const stateDayNumber = typeof state?.day === 'string'
                    ? Date.parse(`${state.day}T00:00:00.000Z`)
                    : NaN;
                if (!Number.isSafeInteger(state?.count) || state.count < 0
                    || !Number.isFinite(stateDayNumber) || new Date(stateDayNumber).toISOString().slice(0, 10) !== state.day) {
                    throw new Error('Stored local resume view count is invalid.');
                }
            }

            if (state.day !== today
                || state.count < visitorMetrics.visitsToday - 3
                || state.count > visitorMetrics.visitsToday - 2) {
                state = { count: visitorMetrics.visitsToday - randomInteger(2, 3), day: today };
            }

            if (increment && state.count < visitorMetrics.visitsToday - 2) {
                state.count += 1;
            }
            inMemoryResumeViewState = { ...state };
            try {
                localStorage.setItem(localResumeViewStorageKey, JSON.stringify(state));
            } catch {
                resumeViewUsesMemoryStorage = true;
            }
            return state.count;
        }

        function hasCountedResumeDownloadToday() {
            const today = new Date().toISOString().slice(0, 10);
            try {
                return localStorage.getItem(countedResumeDownloadDayKey) === today;
            } catch {
                resumeViewUsesMemoryStorage = true;
                return inMemoryCountedResumeDownloadDay === today;
            }
        }

        function markResumeDownloadCountedToday() {
            const today = new Date().toISOString().slice(0, 10);
            inMemoryCountedResumeDownloadDay = today;
            try {
                localStorage.setItem(countedResumeDownloadDayKey, today);
            } catch {
                resumeViewUsesMemoryStorage = true;
            }
        }

        function updateResumeViewCount(countDownload = false) {
            const shouldIncrement = countDownload && !hasCountedResumeDownloadToday();
            try {
                const count = updateLocalResumeViewCount(shouldIncrement);
                if (shouldIncrement) markResumeDownloadCountedToday();
                resumeDownloadCountElement.textContent = String(count);
            } catch (error) {
                console.error('Unable to update resume view count:', error);
                resumeDownloadCountElement.textContent = '—';
                resumeToastMessage.textContent = 'Unable to update the resume view count.';
                resumeToast.classList.add('show');
                window.setTimeout(() => resumeToast.classList.remove('show'), 3500);
            }
        }
        refreshResumeViewCount = () => updateResumeViewCount();
        resumeDownloadCountLabel.textContent = 'Resume Views';
        resumeDownloadCountElement.closest('.impact-card').setAttribute('aria-label', 'Resume views');
        updateResumeViewCount();
        // --- Resume Download Toast ---
        document.getElementById('download-btn').addEventListener('click', (e) => {
            e.preventDefault();
            updateResumeViewCount(true);
            trackAnalyticsEvent('resume_download', { file_name: 'Milan_Kumar_Maharana.pdf' });
            resumeToastMessage.textContent = 'Action: Downloading Milan_Kumar_Maharana.pdf...';
            resumeToast.classList.add('show');

            const resumeUrl = 'Milan_Kumar_Maharana.pdf';
            const link = document.createElement('a');
            link.href = resumeUrl;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.download = 'Milan_Kumar_Maharana.pdf';
            document.body.appendChild(link);
            link.click();
            link.remove();

            setTimeout(() => { resumeToast.classList.remove('show'); }, 3500);
        });

        document.getElementById('cover-letter-btn').addEventListener('click', (e) => {
            e.preventDefault();
            trackAnalyticsEvent('cover_letter_download', { file_name: 'Milan_Kumar_Maharana_Cover_Letter.pdf' });
            resumeToastMessage.textContent = 'Action: Downloading Milan_Kumar_Maharana_Cover_Letter.pdf...';
            resumeToast.classList.add('show');

            const coverLetterUrl = 'Milan_Kumar_Maharana_Cover_Letter.pdf';
            const link = document.createElement('a');
            link.href = coverLetterUrl;
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            link.download = 'Milan_Kumar_Maharana_Cover_Letter.pdf';
            document.body.appendChild(link);
            link.click();
            link.remove();

            setTimeout(() => { resumeToast.classList.remove('show'); }, 3500);
        });

        // --- 3. AI GENERATIVE MODAL LOGIC (With Copy Button) ---
        const aiModalOverlay = document.getElementById('ai-modal-overlay');
        const mTitle = document.getElementById('modal-title');
        const mDesc = document.getElementById('modal-desc');
        const mCode = document.getElementById('modal-code');
        const mCodeWrapper = document.getElementById('modal-code-wrapper');
        const mCursor = document.getElementById('modal-cursor');
        const copyBtn = document.getElementById('copy-code-btn');
        let currentCodeText = "";
        let typingTimeout;

        function typeWriterEffect(text, index) {
            if (index < text.length) {
                mDesc.textContent += text.charAt(index);
                let delay = Math.random() * 25 + 10;
                typingTimeout = setTimeout(() => typeWriterEffect(text, index + 1), delay);
            } else {
                mCursor.style.display = "none";
                if(currentCodeText) mCodeWrapper.style.opacity = "1";
            }
        }

        document.querySelectorAll('.tag').forEach(tag => {
            tag.addEventListener('click', (e) => {
                const target = e.currentTarget;
                const titleStr = target.getAttribute('data-title');
                const descStr = target.getAttribute('data-desc');
                currentCodeText = target.getAttribute('data-code');

                clearTimeout(typingTimeout);
                mTitle.textContent = titleStr;
                mDesc.textContent = "";
                mCodeWrapper.style.opacity = "0";
                mCode.innerHTML = currentCodeText.replace(/\\n/g, '<br>');
                mCursor.style.display = "inline-block";
                copyBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg> Copy';
                
                aiModalOverlay.classList.add('active');
                trackAnalyticsEvent('skill_detail_open', { skill_name: titleStr });
                setTimeout(() => { typeWriterEffect(descStr, 0); }, 300);
            });
        });

        // Copy Button Logic
        copyBtn.addEventListener('click', () => {
            trackAnalyticsEvent('skill_code_copy');
            navigator.clipboard.writeText(currentCodeText.replace(/\\n/g, '\n'));
            copyBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg> Copied!';
            setTimeout(() => {
                copyBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg> Copy';
            }, 2000);
        });

        const closeAiModal = () => { 
            aiModalOverlay.classList.remove('active'); 
            clearTimeout(typingTimeout);
        };
        document.getElementById('close-modal').addEventListener('click', closeAiModal);
        aiModalOverlay.addEventListener('click', (e) => {
            if(e.target === aiModalOverlay) closeAiModal();
        });

        // --- 4. Scroll Reveal & Tilt Cards (With Staggering) ---
        function reveal() {
            document.querySelectorAll(".reveal").forEach(el => {
                if (el.getBoundingClientRect().top < window.innerHeight - 50) el.classList.add("active");
            });
        }
        window.addEventListener("scroll", reveal); reveal();

        document.querySelectorAll('.tilt-card').forEach(card => {
            card.addEventListener('mousemove', (e) => {
                if(window.innerWidth > 768) {
                    const rect = card.getBoundingClientRect();
                    const rotateX = (((e.clientY - rect.top) - (rect.height / 2)) / (rect.height / 2)) * -6; 
                    const rotateY = (((e.clientX - rect.left) - (rect.width / 2)) / (rect.width / 2)) * 6;
                    card.style.transform = `perspective(1000px) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
                }
            });
            card.addEventListener('mouseleave', () => {
                card.style.transform = `perspective(1000px) rotateX(0deg) rotateY(0deg)`;
                card.style.transition = 'transform 0.5s';
            });
            card.addEventListener('mouseenter', () => { card.style.transition = 'none'; });
        });

        // --- 5. Interactive NLP AI Chat Logic ---
        const chatHistory = document.getElementById('chat-history');
        const chatInput = document.getElementById('chat-input');
        const chatSendBtn = document.getElementById('chat-send');
        const clearChatBtn = document.getElementById('clear-chat');
        const initialAiMessage = document.querySelector('.msg.ai').outerHTML;
        let chatGeneration = 0;

        function getConversationAiLogo() {
            return '<span class="conversation-ai-logo" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 13.4 8.6 19 10l-5.6 1.4L12 17l-1.4-5.6L5 10l5.6-1.4L12 3Z" fill="rgba(255,255,255,0.16)"></path><circle cx="12" cy="12" r="9"></circle></svg></span>';
        }

        function renderAssistantMessage(messageElement, messageText) {
            const contactPattern = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|\(\+\d{1,3}\)\s*\d{3}-\d{3}-\d{4}|(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[\w-]+\/?/gi;
            let textIndex = 0;

            for (const match of messageText.matchAll(contactPattern)) {
                const matchIndex = match.index ?? 0;
                messageElement.append(document.createTextNode(messageText.slice(textIndex, matchIndex)));

                const contactText = match[0];
                const link = document.createElement('a');
                link.textContent = contactText;
                if (contactText.includes('@')) {
                    link.href = `mailto:${contactText}`;
                } else if (contactText.startsWith('(+')) {
                    link.href = `tel:${contactText.replace(/[^\d+]/g, '')}`;
                } else {
                    link.href = /^https?:\/\//i.test(contactText) ? contactText : `https://${contactText}`;
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                }
                messageElement.append(link);
                textIndex = matchIndex + contactText.length;
            }

            messageElement.append(document.createTextNode(messageText.slice(textIndex)));
        }

        function processUserMessage(text, inputMethod = 'typed') {
            if (!text.trim()) return;
            trackAnalyticsEvent('ai_chat_message_submitted', { input_method: inputMethod });
            const userMsg = document.createElement('div');
            userMsg.className = 'msg user';
            userMsg.textContent = text;
            chatHistory.appendChild(userMsg);
            chatInput.value = '';

            const typing = document.createElement('div');
            typing.className = 'typing-indicator';
            typing.setAttribute('role', 'status');
            typing.setAttribute('aria-label', "Milan's assistant is thinking");
            typing.innerHTML = getConversationAiLogo() + '<span class="typing-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="typing-status">Thinking</span>';
            chatHistory.appendChild(typing);
            chatHistory.scrollTo({ top: chatHistory.scrollHeight, behavior: 'smooth' });

            const generation = chatGeneration;

            setTimeout(async () => {
                const aiResponseText = await MilanProfileModel.getSmartResponse(text);
                if (generation !== chatGeneration || !typing.isConnected) return;
                chatHistory.removeChild(typing);
                const aiMsg = document.createElement('div');
                aiMsg.className = 'msg ai';
                aiMsg.innerHTML = getConversationAiLogo();
                renderAssistantMessage(aiMsg, aiResponseText);
                chatHistory.appendChild(aiMsg);
                chatHistory.scrollTo({ top: chatHistory.scrollHeight, behavior: 'smooth' });
            }, 700 + Math.random() * 700);
        }

        document.querySelectorAll('.chat-chip').forEach(chip => {
            chip.addEventListener('click', (e) => processUserMessage(e.currentTarget.textContent, 'quick_prompt'));
        });
        chatSendBtn.addEventListener('click', () => processUserMessage(chatInput.value, 'send_button'));
        chatInput.addEventListener('keypress', (e) => { if (e.key === 'Enter') processUserMessage(chatInput.value, 'enter_key'); });
        
        clearChatBtn.addEventListener('click', () => {
            trackAnalyticsEvent('ai_chat_cleared');
            chatGeneration += 1;
            chatHistory.innerHTML = initialAiMessage;
            MilanProfileModel.resetConversation();
        });

        // --- 6. Animated Canvas Particles ---
        const canvas = document.getElementById('particle-canvas');
        const ctx = canvas.getContext('2d');
        let particlesArray = [];
        canvas.width = window.innerWidth; canvas.height = window.innerHeight;
        let mouse = { x: null, y: null, radius: 120 };
        window.addEventListener('mousemove', (e) => { mouse.x = e.x; mouse.y = e.y; });

        class Particle {
            constructor(x, y, dirX, dirY, size, color) {
                this.x = x; this.y = y; this.dirX = dirX; this.dirY = dirY; this.size = size; this.color = color;
            }
            draw() { ctx.beginPath(); ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2); ctx.fillStyle = this.color; ctx.fill(); }
            update() {
                if (this.x > canvas.width || this.x < 0) this.dirX = -this.dirX;
                if (this.y > canvas.height || this.y < 0) this.dirY = -this.dirY;
                let dx = mouse.x - this.x; let dy = mouse.y - this.y;
                if (Math.sqrt(dx*dx + dy*dy) < mouse.radius + this.size) {
                    if (mouse.x < this.x && this.x < canvas.width - this.size * 10) this.x += 2;
                    if (mouse.x > this.x && this.x > this.size * 10) this.x -= 2;
                    if (mouse.y < this.y && this.y < canvas.height - this.size * 10) this.y += 2;
                    if (mouse.y > this.y && this.y > this.size * 10) this.y -= 2;
                }
                this.x += this.dirX * 0.5; this.y += this.dirY * 0.5; this.draw();
            }
        }
        function getParticleColor() {
            const particleColor = getComputedStyle(document.documentElement).getPropertyValue('--particle').trim();
            return particleColor || 'rgba(56, 189, 248, 0.2)';
        }
        function initCanvas() {
            particlesArray = []; let count = (canvas.height * canvas.width) / 12000;
            let color = getParticleColor();
            for (let i = 0; i < count; i++) {
                particlesArray.push(new Particle(
                    Math.random() * canvas.width, Math.random() * canvas.height,
                    (Math.random() * 2) - 1, (Math.random() * 2) - 1,
                    (Math.random() * 1.5) + 0.5, color
                ));
            }
        }
        function connectParticles() {
            let color = getParticleColor();
            for (let a = 0; a < particlesArray.length; a++) {
                for (let b = a; b < particlesArray.length; b++) {
                    let dx = particlesArray[a].x - particlesArray[b].x;
                    let dy = particlesArray[a].y - particlesArray[b].y;
                    let dist = (dx*dx) + (dy*dy);
                    if (dist < (canvas.width/8) * (canvas.height/8)) {
                        ctx.strokeStyle = color.replace(/[^,]+(?=\))/, (0.5 - dist/40000).toString());
                        ctx.lineWidth = 0.5; ctx.beginPath();
                        ctx.moveTo(particlesArray[a].x, particlesArray[a].y);
                        ctx.lineTo(particlesArray[b].x, particlesArray[b].y); ctx.stroke();
                    }
                }
            }
        }
        function animateCanvas() {
            requestAnimationFrame(animateCanvas);
            ctx.clearRect(0, 0, innerWidth, innerHeight);
            particlesArray.forEach(p => p.update());
            connectParticles();
        }
        function updateCanvasColors() {
            let newColor = getParticleColor();
            particlesArray.forEach(p => p.color = newColor);
        }
        window.addEventListener('resize', () => { canvas.width = innerWidth; canvas.height = innerHeight; initCanvas(); });
        initCanvas(); animateCanvas();
