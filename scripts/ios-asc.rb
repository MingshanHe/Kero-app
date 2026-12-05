#!/usr/bin/env ruby
# App Store Connect API key helper for .github/workflows/ios-testflight.yml.
#
#   ruby scripts/ios-asc.rb check          sign in with the key, then look for the
#                                          app and its two identifiers
#   ruby scripts/ios-asc.rb write <path>   write the key as a .p8 file
#
# Reads ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_P8 (the .p8 file as it is, or
# base64 of it), and the app's identifiers from KERO_IOS_BUNDLE_ID,
# KERO_IOS_WIDGET_BUNDLE_ID and KERO_IOS_APP_GROUP.
# Prints GitHub Actions annotations; never prints the key.
require "base64"
require "json"
require "net/http"
require "openssl"
require "uri"

APP_ID = ENV["KERO_IOS_BUNDLE_ID"].to_s.empty? ? "app.kero.mobile" : ENV["KERO_IOS_BUNDLE_ID"]
WIDGET_ID = ENV["KERO_IOS_WIDGET_BUNDLE_ID"].to_s.empty? ? "#{APP_ID}.widget" : ENV["KERO_IOS_WIDGET_BUNDLE_ID"]
GROUP = ENV["KERO_IOS_APP_GROUP"].to_s.empty? ? "group.#{APP_ID}" : ENV["KERO_IOS_APP_GROUP"]
SET_KEY = "Set it again from the downloaded file: gh secret set APPLE_API_KEY_P8 < AuthKey_XXXXXXXXXX.p8"

def note(msg)
  puts "::notice title=TestFlight::#{msg}"
end

def warn!(msg)
  puts "::warning title=TestFlight::#{msg}"
end

def fail!(msg)
  puts "::error title=TestFlight::#{msg}"
  exit 1
end

# The key as a clean PEM, whatever happened to its line breaks on the way into the secret.
def key_pem
  raw = ENV["ASC_KEY_P8"].to_s.gsub("\\n", "\n")
  raw = Base64.decode64(raw) unless raw.include?("PRIVATE KEY")
  fail!("The .p8 secret is not an App Store Connect key (no PRIVATE KEY in it). #{SET_KEY}") unless raw.include?("PRIVATE KEY")
  body = raw.gsub(/-----[A-Z ]+-----/, "").gsub(/\s+/, "")
  pem = "-----BEGIN PRIVATE KEY-----\n#{body.scan(/.{1,64}/).join("\n")}\n-----END PRIVATE KEY-----\n"
  begin
    key = OpenSSL::PKey.read(pem)
  rescue StandardError
    fail!("The .p8 secret holds a damaged key: #{body.length} characters of key data, a key from App Store Connect has about 200. #{SET_KEY}")
  end
  fail!("The .p8 secret is not an App Store Connect key (wrong key type). #{SET_KEY}") unless key.is_a?(OpenSSL::PKey::EC)
  pem
end

def b64(data)
  Base64.urlsafe_encode64(data).delete("=")
end

# A short-lived token for the App Store Connect API (JWT, ES256).
def token(pem, key_id, issuer)
  now = Time.now.to_i
  head = { alg: "ES256", kid: key_id, typ: "JWT" }
  claims = { iss: issuer, iat: now, exp: now + 600, aud: "appstoreconnect-v1" }
  signed = "#{b64(head.to_json)}.#{b64(claims.to_json)}"
  der = OpenSSL::PKey.read(pem).dsa_sign_asn1(OpenSSL::Digest::SHA256.digest(signed))
  r, s = OpenSSL::ASN1.decode(der).value.map { |n| n.value.to_s(2).rjust(32, "\x00".b)[-32, 32] }
  "#{signed}.#{b64(r + s)}"
end

def api(path, jwt)
  uri = URI("https://api.appstoreconnect.apple.com#{path}")
  req = Net::HTTP::Get.new(uri)
  req["Authorization"] = "Bearer #{jwt}"
  res = Net::HTTP.start(uri.host, uri.port, use_ssl: true, open_timeout: 20, read_timeout: 40) { |h| h.request(req) }
  body = begin
    JSON.parse(res.body.to_s)
  rescue StandardError
    {}
  end
  [res.code.to_i, body]
end

def detail(body)
  e = (body["errors"] || []).first || {}
  [e["code"], e["title"], e["detail"]].compact.join(" · ")
end

def check
  key_id = ENV["ASC_KEY_ID"].to_s.gsub(/\s+/, "")
  issuer = ENV["ASC_ISSUER_ID"].to_s.gsub(/\s+/, "")
  pem = key_pem
  unless key_id =~ /\A[A-Z0-9]{10}\z/
    warn!("APPLE_API_KEY_ID does not look like a Key ID: #{key_id.length} characters, a Key ID has 10 letters and digits (the X's in AuthKey_XXXXXXXXXX.p8).")
  end
  unless issuer =~ /\A\h{8}-\h{4}-\h{4}-\h{4}-\h{12}\z/
    warn!("The Issuer ID secret does not look like an Issuer ID: #{issuer.length} characters, an Issuer ID looks like xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx (above the list of Team Keys in App Store Connect). An Individual key has none and cannot be used here.")
  end

  jwt = token(pem, key_id, issuer)
  code, body = api("/v1/apps?filter%5BbundleId%5D=#{APP_ID}&fields%5Bapps%5D=bundleId,name&limit=50", jwt)
  if code == 401
    fail!("App Store Connect did not accept the API key (401 #{detail(body)}). The Key ID, the Issuer ID and the .p8 must come from the same Team key: App Store Connect > Users and Access > Integrations > App Store Connect API > Team Keys.")
  elsif code != 200
    fail!("App Store Connect answered #{code} (#{detail(body)}) when listing the apps. The key needs the Admin role.")
  end
  note("App Store Connect accepted the API key.")
  ok = true
  app = (body["data"] || []).find { |a| a.dig("attributes", "bundleId") == APP_ID }
  if app
    note("App in App Store Connect: #{app.dig("attributes", "name")} (#{APP_ID}).")
  else
    puts "::error title=TestFlight::No app with the bundle ID #{APP_ID} in App Store Connect. Create it: Apps > + > New App, platform iOS, bundle ID #{APP_ID}."
    ok = false
  end

  code, body = api("/v1/bundleIds?filter%5Bidentifier%5D=#{APP_ID},#{WIDGET_ID}&include=bundleIdCapabilities&limit=200", jwt)
  if code != 200
    warn!("Could not read the identifiers (#{code} #{detail(body)}); going on.")
  else
    caps = {}
    (body["included"] || []).each { |c| caps[c["id"]] = c.dig("attributes", "capabilityType") }
    [APP_ID, WIDGET_ID].each do |id|
      b = (body["data"] || []).find { |x| x.dig("attributes", "identifier") == id }
      if b.nil?
        puts "::error title=TestFlight::The identifier #{id} is not registered. developer.apple.com/account > Identifiers > + > App IDs > App, bundle ID #{id} (Explicit), with App Groups ticked."
        ok = false
        next
      end
      have = (b.dig("relationships", "bundleIdCapabilities", "data") || []).map { |c| caps[c["id"]] }
      if have.include?("APP_GROUPS")
        note("Identifier #{id}: registered, App Groups on.")
      else
        puts "::error title=TestFlight::The identifier #{id} does not have App Groups. developer.apple.com/account > Identifiers > #{id} > tick App Groups > Configure > #{GROUP} > Save."
        ok = false
      end
    end
  end
  unless WIDGET_ID.start_with?("#{APP_ID}.")
    warn!("The widget's identifier #{WIDGET_ID} does not begin with the app's identifier and a period (#{APP_ID}.). Xcode or App Store Connect may refuse an extension named like that; #{APP_ID}.widget is the usual form.")
  end
  exit 1 unless ok
end

case ARGV[0]
when "check"
  check
when "write"
  path = ARGV[1] or abort("usage: ios-asc.rb write <path>")
  File.write(path, key_pem)
  File.chmod(0o600, path)
else
  abort("usage: ios-asc.rb check | write <path>")
end
