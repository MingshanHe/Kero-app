#!/usr/bin/env ruby
# Checks the Google sign-in client that is built into Kero
# (.github/workflows/google-client.yml and build.yml).
#
#   ruby scripts/google-client.rb          exit 1 when the client does not work
#   ruby scripts/google-client.rb --warn   only warn (for the build)
#
# Reads KERO_GOOGLE_CLIENT_ID and KERO_GOOGLE_CLIENT_SECRET. Looks at their shape,
# then asks Google's token endpoint with a made-up authorization code: Google
# answers "invalid_grant" for a client it knows (the code is wrong, the client is
# right) and "invalid_client" for one it does not know or whose secret is wrong.
# Prints GitHub Actions annotations; never prints the ID or the secret.
require "json"
require "net/http"
require "uri"

WARN_ONLY = ARGV.include?("--warn")
SET_ID = "Set it again: gh secret set KERO_GOOGLE_CLIENT_ID (paste the Client ID, nothing else)"
SET_SECRET = "Set it again: gh secret set KERO_GOOGLE_CLIENT_SECRET (paste the Client secret, nothing else)"

def note(msg)
  puts "::notice title=Google sign-in::#{msg}"
end

def warn!(msg)
  puts "::warning title=Google sign-in::#{msg}"
end

def fail!(msg)
  puts "::#{WARN_ONLY ? 'warning' : 'error'} title=Google sign-in::#{msg}"
  $problems += 1
end

$problems = 0

# What a value looks like, without showing it.
def shape(v)
  return "is the whole downloaded JSON file" if v.start_with?("{")
  return "has quotation marks around it" if v =~ /\A["'“”‘’]/ || v =~ /["'“”‘’]\z/
  return "has a space or a line break in the middle" if v =~ /\s/
  return "is a web address" if v =~ %r{\Ahttps?://}i
  nil
end

id = ENV["KERO_GOOGLE_CLIENT_ID"].to_s.strip
secret = ENV["KERO_GOOGLE_CLIENT_SECRET"].to_s.strip

if id.empty? && secret.empty?
  note "No built-in Google client (KERO_GOOGLE_CLIENT_ID / KERO_GOOGLE_CLIENT_SECRET are not set): users fill in their own."
  exit 0
end
if id.empty? || secret.empty?
  fail! "Only one of KERO_GOOGLE_CLIENT_ID and KERO_GOOGLE_CLIENT_SECRET is set; the build has no one-click sign-in without both."
  exit(WARN_ONLY ? 0 : 1)
end

# The client ID: <project number>-<32 characters>.apps.googleusercontent.com
if (s = shape(id))
  fail! "KERO_GOOGLE_CLIENT_ID #{s}. #{SET_ID}"
elsif id.start_with?("GOCSPX-")
  fail! "KERO_GOOGLE_CLIENT_ID holds a client secret (it starts with GOCSPX-): the two values are swapped or the wrong one was pasted. #{SET_ID}"
elsif id !~ /\.apps\.googleusercontent\.com\z/
  kind = id =~ /\A\d+\z/ ? "a number only (a project number?)" : "#{id.length} characters"
  fail! "KERO_GOOGLE_CLIENT_ID does not end in .apps.googleusercontent.com (it is #{kind}), so it is not a client ID. In Google Auth Platform > Clients, open the Desktop client and copy \"Client ID\". #{SET_ID}"
elsif id !~ /\A\d+-[0-9a-z]+\.apps\.googleusercontent\.com\z/
  fail! "KERO_GOOGLE_CLIENT_ID ends in .apps.googleusercontent.com but has unexpected characters before it. #{SET_ID}"
else
  note "The client ID has the right form."
end

if (s = shape(secret))
  fail! "KERO_GOOGLE_CLIENT_SECRET #{s}. #{SET_SECRET}"
elsif secret =~ /\.apps\.googleusercontent\.com\z/
  fail! "KERO_GOOGLE_CLIENT_SECRET holds a client ID: the two values are swapped or the wrong one was pasted. #{SET_SECRET}"
elsif !secret.start_with?("GOCSPX-")
  warn! "The client secret does not start with GOCSPX- as Google's current secrets do (#{secret.length} characters). An old secret can be fine; the check with Google below decides."
end

# Ask Google (pointless when the values are visibly wrong).
exit(WARN_ONLY ? 0 : 1) unless $problems.zero?
begin
  res = Net::HTTP.post_form(
    URI("https://oauth2.googleapis.com/token"),
    "grant_type" => "authorization_code",
    "code" => "kero-client-check",
    "client_id" => id,
    "client_secret" => secret,
    "redirect_uri" => "http://127.0.0.1:1"
  )
  body = JSON.parse(res.body) rescue {}
  err = body["error"].to_s
  desc = body["error_description"].to_s
  case err
  when "invalid_grant"
    note "Google knows this client and accepts its secret."
  when "invalid_client"
    if desc =~ /not found/i
      fail! "Google does not know this client ID (\"#{desc}\"). The value is not the Client ID of an existing OAuth client: it was mistyped, or the client was deleted. In Google Auth Platform > Clients, open the Desktop client and copy \"Client ID\". #{SET_ID}"
    else
      fail! "Google knows the client ID but rejects the secret (\"#{desc}\"). In Google Auth Platform > Clients, open the client and copy its secret, or add a new one. #{SET_SECRET}"
    end
  when "deleted_client"
    fail! "This OAuth client was deleted in Google Cloud (\"#{desc}\"). Create a new Desktop client and set both secrets again."
  when "redirect_uri_mismatch"
    fail! "Google knows the client, but it is not of the type \"Desktop app\" (\"#{desc}\"). Kero signs in through http://127.0.0.1:<port>, which only a Desktop client allows. Create one and set both secrets again."
  when "unauthorized_client", "disabled_client"
    fail! "Google refuses this client (#{err}: \"#{desc}\"). Check that it is a Desktop client and that it is enabled."
  else
    warn! "Unexpected answer from Google (HTTP #{res.code}, error \"#{err}\": \"#{desc}\"); the client could not be checked."
  end
rescue StandardError => e
  warn! "Could not reach Google (#{e.class}); the client was not checked."
end

if $problems.zero?
  note "The built-in Google client works. Whether everyone can sign in also depends on the app being \"In production\" in Google Auth Platform > Audience."
  exit 0
end
exit(WARN_ONLY ? 0 : 1)
