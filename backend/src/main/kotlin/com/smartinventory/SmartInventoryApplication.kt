package com.smartinventory

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.context.properties.ConfigurationPropertiesScan
import org.springframework.boot.runApplication

@SpringBootApplication
@ConfigurationPropertiesScan
class SmartInventoryApplication

fun main(args: Array<String>) {
    runApplication<SmartInventoryApplication>(*args)
}
