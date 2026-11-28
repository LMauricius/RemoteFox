# [Feature] Controller refinements

Open ideas for the phone page that were deferred during v0.1.

## [Feature] Seek hold behaviour

Holding a seek button currently does nothing; seek fires on release only. Decide what a hold should do (repeat, larger step, scrubbing).

## [Feature] Chapter segments on the progress bar

Split the progress bar into one segment per chapter (small gaps at chapter starts), so chapter boundaries are visible and a drag can aim for one. Chapter start times are needed in the state or the features channel; today only `has.chapters` and the Chapters feature reach the phone.

## [Task] Wide player and mute buttons
    done: true

A column between the volume pill and fullscreen: wide player on top, mute below. Wide, mute and fullscreen show their state as pressed buttons. Side buttons prefer the bottom row; fullscreen stays on top.

## [Feature] Volume level feedback

Volume buttons give no visual feedback. Candidates: a brief percentage overlay or a thin level indicator inside the volume pill. `state.vol` and `state.muted` are already sent.
