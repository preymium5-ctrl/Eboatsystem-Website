// ESMI films: play by themselves while on screen, pause when scrolled away, no visible player.
// Browsers refuse sound until the visitor has clicked or tapped something, so sound is tried first,
// then the film runs silently and the first click, tap or key press turns the sound on.
document.querySelectorAll('.esmiFilmPlayer').forEach(function (box) {
	var video = box.querySelector('video'), button = box.querySelector('button');
	var onScreen = false, wantSound = true, heard = false;

	function show() {
		box.classList.toggle('isSilent', video.muted);
		button.setAttribute('aria-label', video.muted ? 'Turn the sound on' : 'Turn the sound off');
	}
	function start() {
		video.muted = !wantSound;
		var playing = video.play();
		if (!playing) return show();
		playing.then(function () { if (!video.muted) heard = true; if (!onScreen) video.pause(); show(); }, function (error) {
			if (!onScreen || error.name !== 'NotAllowedError' || video.muted) return;
			video.muted = true;
			show();
			video.play().catch(function () {});
		});
	}
	function soundOn() {
		wantSound = true;
		if (!heard) { heard = true; video.currentTime = 0; }   // first time with sound: from the beginning
		video.muted = false;
		video.play().catch(function () { video.muted = true; show(); });
		show();
	}
	box.addEventListener('click', function (event) {
		event.stopPropagation();
		if (video.muted || video.paused) soundOn();
		else { wantSound = false; video.muted = true; show(); }
	});
	function firstGesture() { if (onScreen && video.muted && wantSound) soundOn(); }
	document.addEventListener('click', firstGesture);
	document.addEventListener('keydown', function (event) { if (!box.contains(event.target)) firstGesture(); });

	if (matchMedia('(prefers-reduced-motion: reduce)').matches) { box.classList.add('isSilent'); onScreen = true; return; }   // cover only, plays on a click
	new IntersectionObserver(function (entries, observer) {
		if (entries[0].isIntersecting) { video.preload = 'auto'; observer.disconnect(); }
	}, {rootMargin: '700px 0px'}).observe(box);
	new IntersectionObserver(function (entries) {
		var visible = entries[entries.length - 1].intersectionRatio >= .5;
		if (visible === onScreen) return;
		onScreen = visible;
		if (visible) start(); else video.pause();
	}, {threshold: [0, .5]}).observe(box);
	document.addEventListener('visibilitychange', function () { if (document.hidden) video.pause(); else if (onScreen) start(); });
});
