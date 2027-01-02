-- One thing done to the shell's menu bar from outside, as a person would, for run.mjs (needs Accessibility, which
-- GitHub's Mac runners give osascript).
--   read <menu> <picture>   opens the menu, takes a picture of the screen and prints "name|enabled|key|modifiers" lines
--   click <menu> <item> [<item in its submenu>]
--   key <character>         with Command
--   type <text>
on run argv
	set processId to (item 1 of argv) as integer
	set todo to item 2 of argv
	tell application "System Events"
		set app_ to first process whose unix id is processId
		set frontmost of app_ to true
		delay 0.5
		if todo is "key" then
			keystroke (item 3 of argv) using command down
			delay 0.5
			return ""
		end if
		if todo is "type" then
			keystroke (item 3 of argv)
			delay 0.5
			return ""
		end if
		-- The first menu is Apple's and the second the app's, whatever it is called.
		if item 3 of argv is "app" then
			set bar_ to menu bar item 2 of menu bar 1 of app_
		else
			set bar_ to menu bar item (item 3 of argv) of menu bar 1 of app_
		end if
		if todo is "click" then
			if (count of argv) is 5 then
				click menu item (item 5 of argv) of menu 1 of menu item (item 4 of argv) of menu 1 of bar_
			else
				click menu item (item 4 of argv) of menu 1 of bar_
			end if
			delay 0.5
			return ""
		end if
		click bar_
		delay 1
		do shell script "screencapture -x " & quoted form of (item 4 of argv)
		set lines_ to ""
		repeat with entry in menu items of menu 1 of bar_
			-- Help begins with the system's search field, which has none of these and is no item of ours.
			try
				set char_ to value of attribute "AXMenuItemCmdChar" of entry
				set mods_ to value of attribute "AXMenuItemCmdModifiers" of entry
				if char_ is missing value then
					set char_ to ""
					set mods_ to ""
				end if
				set name_ to name of entry
				if name_ is missing value then set name_ to "-"
				set lines_ to lines_ & name_ & "|" & (enabled of entry) & "|" & char_ & "|" & mods_ & linefeed
			end try
		end repeat
		key code 53
		delay 0.5
		return lines_
	end tell
end run
