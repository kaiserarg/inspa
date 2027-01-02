-- One thing done to the shell's window from outside, as a person would, for run.mjs (needs Accessibility, which
-- GitHub's Mac runners give osascript). Prints "x,y,w,h,screen width,screen height".
on run argv
	set processId to (item 1 of argv) as integer
	set todo to item 2 of argv
	tell application "Finder" to set desk to bounds of window of desktop
	tell application "System Events"
		set app_ to first process whose unix id is processId
		set frontmost of app_ to true
		delay 0.5
		if todo is "quit" then
			keystroke "q" using command down
			return ""
		end if
		if todo is "set" then
			set size of window 1 of app_ to {(item 5 of argv) as integer, (item 6 of argv) as integer}
			set position of window 1 of app_ to {(item 3 of argv) as integer, (item 4 of argv) as integer}
		end if
		if todo is "zoom" then click menu item "Zoom" of menu 1 of menu bar item "Window" of menu bar 1 of app_
		delay 1
		set {x, y} to position of window 1 of app_
		set {w, h} to size of window 1 of app_
	end tell
	return (x as text) & "," & y & "," & w & "," & h & "," & (item 3 of desk) & "," & (item 4 of desk)
end run
