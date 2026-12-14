# Applies Mark7 branding to the inbox (Chatwoot CE). Safe to run again.
# Run: docker compose run --rm inbox bundle exec rails runner /app/mark7_branding.rb
domain = ENV.fetch('MARK7_DOMAIN')

brand = {
  'INSTALLATION_NAME' => 'Mark7',
  'BRAND_NAME'        => 'Mark7',
  'LOGO'              => '/mark7/logo.svg',
  'LOGO_DARK'         => '/mark7/logo_dark.svg',
  'LOGO_THUMBNAIL'    => '/mark7/logo_thumbnail.svg',
  'BRAND_URL'         => "https://#{domain}",
  'WIDGET_BRAND_URL'  => "https://#{domain}",
  'TERMS_URL'         => "https://#{domain}/terms",
  'PRIVACY_URL'       => "https://#{domain}/privacy",
  'DISPLAY_MANIFEST'  => false
}

brand.each do |name, value|
  config = InstallationConfig.find_or_initialize_by(name: name)
  config.value = value
  config.locked = false if config.respond_to?(:locked=)
  config.save!
  puts "set #{name} = #{value}"
end

GlobalConfig.clear_cache if GlobalConfig.respond_to?(:clear_cache)
puts 'Mark7 inbox branding applied.'
