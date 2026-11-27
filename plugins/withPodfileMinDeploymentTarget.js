/**
 * Clamps every CocoaPod's IPHONEOS_DEPLOYMENT_TARGET to the app minimum
 * (15.1) during pod install. Newer EAS worker images run Xcode 27 (SDK
 * 27.1), which hard-errors on pod targets below 15.0 — third-party pods
 * (SDWebImage 9.0, ReachabilitySwift 12.0, lottie 13.0, …) all declare
 * older targets, so the clamp is required for those images to build.
 */
const { withPodfile } = require('@expo/config-plugins')

const CLAMP_HOOK = `
  # [qa-build] Clamp pod deployment targets — Xcode 27 errors below 15.0.
  installer.pods_project.targets.each do |target|
    target.build_configurations.each do |config|
      current = config.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
      config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '15.1' if current.nil? || current.to_f < 15.1
    end
  end
`

module.exports = function withPodfileMinDeploymentTarget(config) {
  return withPodfile(config, cfg => {
    const contents = cfg.modResults?.contents ?? ''
    if (contents.includes('[qa-build] Clamp pod deployment targets')) return cfg
    const marker = /post_install do \|installer\|/
    if (!marker.test(contents)) {
      throw new Error(
        'withPodfileMinDeploymentTarget: no post_install block found in Podfile to hook into'
      )
    }
    cfg.modResults.contents = contents.replace(
      marker,
      `post_install do |installer|\n${CLAMP_HOOK}`
    )
    return cfg
  })
}
